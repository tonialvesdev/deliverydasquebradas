import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type {
  Business,
  IfoodIntegrationStatus,
  IfoodOrderInfo,
  MenuProduct,
  StorefrontOrder,
  StorefrontOrderStatus,
  StorefrontSettings
} from '../../../src/types';
import type { CancelReasonId } from '../../../src/utils/cancelamento';
import { deriveSecretKey } from '../../auth/session';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../../database/repository';
import { changeOrderStatus, nextOrderNumber, recordOrderEffects } from '../../routes/storefront';
import { nextTicketNumber, ticketPeriodFor } from '../numeroComanda';
import { reportServerError } from '../errorReports';
import { publishLiveEvent } from '../liveEvents';
import { onOrderChange } from '../orderHooks';
import {
  acknowledgeEvents,
  answerDispute,
  cancellationReasons,
  exchangeAuthorizationCode,
  IfoodApiError,
  ifoodConfigured,
  listMerchants,
  orderAction,
  orderDetails,
  pollEvents,
  refreshAccessToken,
  requestCancellation,
  requestUserCode,
  createInterruption,
  deleteInterruption,
  type IfoodCancellationReason,
  type IfoodEvent,
  type IfoodOrderAction,
  type IfoodToken
} from './api';
import { cents, mapIfoodOrder } from './mapping';
import type { PlatformSale } from '../../../src/utils/canalDeVenda';
import { applyOrderEffects } from '../orderEffects';

/**
 * Integração com o iFood: vínculo de cada loja, o "worker" que busca os eventos a
 * cada 30 segundos, a importação dos pedidos para o quadro do PDV e o caminho de
 * volta (mudança de etapa no PDV → ação no iFood).
 *
 * Regras que vêm da documentação do iFood:
 * - polling a cada 30 s (é também o que mantém a loja aberta no app do iFood);
 * - o evento só recebe "acknowledgment" depois de gravado aqui; o que falhar volta no próximo polling;
 * - o mesmo evento pode chegar mais de uma vez: tudo aqui é idempotente (pedido pelo externalId,
 *   ações pelo que já foi avisado);
 * - o token de acesso é renovado pelo `expiresIn` recebido e de novo se o iFood responder 401.
 */

const CONNECTIONS = 'ifood-connections';
const ORDERS = 'storefront-orders';
export const POLL_INTERVAL_MS = 30_000;
/** Quantas lojas são consultadas ao mesmo tempo em cada rodada. */
const POLL_CONCURRENCY = 8;
/** Renova o token quando faltar menos que isso para expirar. */
const TOKEN_MARGIN_MS = 5 * 60_000;
/** Depois de vincular, o iFood pode levar até 10 minutos para liberar a loja no token. */
const PERMISSION_RETRY_MS = 2 * 60_000;
const MAX_BACKOFF_MS = 5 * 60_000;

type StoredConnection = {
  id: string;
  businessId: string;
  status: IfoodIntegrationStatus['status'];
  merchantId?: string;
  merchantName?: string;
  merchants?: { id: string; name: string }[];
  userCode?: string;
  verificationUrl?: string;
  verificationUrlComplete?: string;
  userCodeExpiresAt?: string;
  verifierEncrypted?: string;
  accessTokenEncrypted?: string;
  refreshTokenEncrypted?: string;
  accessTokenExpiresAt?: string;
  linkedAt?: string;
  lastPollAt?: string;
  lastPollOk?: boolean;
  lastEventAt?: string;
  lastError?: string;
  lastErrorAt?: string;
  failures?: number;
  nextPollAt?: string;
  ordersImported?: number;
  updatedAt: string;
};

/* ---------- segredos criptografados (AES-256-GCM, como os tokens da NFC-e) ---------- */

const secretKey = () => {
  const fromEnv = process.env.IFOOD_TOKEN_ENCRYPTION_KEY?.trim();
  return fromEnv ? createHash('sha256').update(fromEnv).digest() : deriveSecretKey('ifood-token');
};

function encrypt(plain?: string) {
  if (!plain) return undefined;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
}

/** Segredo ilegível (a chave mudou) volta vazio: a loja precisa vincular de novo. */
function decrypt(value?: string) {
  if (!value) return '';
  try {
    const [iv, tag, encrypted] = value.split('.');
    const decipher = createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/* ---------- vínculo da loja ---------- */

export const ifoodPollingEnabled = () => ifoodConfigured() && process.env.IFOOD_POLLING?.trim() !== '0';

async function connectionFor(businessId: string) {
  return (await readCollectionBy<StoredConnection>(CONNECTIONS, 'businessId', businessId))[0];
}

async function saveConnection(businessId: string, changes: Partial<StoredConnection>, replace = false) {
  return mutateCollection<StoredConnection, StoredConnection>(CONNECTIONS, (items) => {
    const current = items.find((item) => item.businessId === businessId);
    const next: StoredConnection = {
      ...(replace ? {} : current),
      id: current?.id ?? randomUUID(),
      businessId,
      status: current?.status ?? 'disconnected',
      ...changes,
      updatedAt: new Date().toISOString()
    } as StoredConnection;
    return { items: [...items.filter((item) => item.businessId !== businessId), next], result: next };
  });
}

/**
 * Pedido do iFood vira comanda (quadro do PDV, cozinha, impressora, aceite e etapas sincronizadas)?
 * Padrão: não. O pedido só soma nas vendas do iFood no CRM; a loja aceita e acompanha no Gestor de
 * Pedidos do iFood. IFOOD_COMANDA=1 volta ao modo comanda.
 */
export const ifoodAsTicket = () => /^(1|true|sim)$/i.test(process.env.IFOOD_COMANDA?.trim() ?? '');
const SALES = 'platform-sales';

/**
 * Modo só CRM: grava a venda do pedido (uma vez só) e marca como cancelada se o iFood cancelar.
 * Nada é confirmado no iFood por aqui.
 */
async function recordIfoodSale(businessId: string, ifoodOrderId: string, code: string) {
  const externalId = externalIdOf(ifoodOrderId);
  const existing = (await readCollectionBy<PlatformSale>(SALES, 'businessId', businessId)).find(
    (sale) => sale.externalId === externalId
  );
  if (code === 'CANCELLED') {
    if (existing && existing.status !== 'cancelled')
      await mutateCollection<PlatformSale, true>(SALES, (items) => ({
        items: items.map((item) => (item.id === existing.id ? { ...item, status: 'cancelled' } : item)),
        result: true
      }));
    return;
  }
  // Já gravado, ou fim de um pedido de antes do vínculo: nada a fazer.
  if (existing || code === 'CONCLUDED') return;
  const details = await withToken(businessId, (token) => orderDetails(token, ifoodOrderId));
  const soldAt = Date.parse(details.createdAt ?? '');
  const created = await mutateCollection<PlatformSale, boolean>(SALES, (items) => {
    if (items.some((item) => item.businessId === businessId && item.externalId === externalId))
      return { items, result: false };
    const sale: PlatformSale = {
      id: randomUUID(),
      businessId,
      platform: 'ifood',
      externalId,
      orders: 1,
      total: cents(details.total?.orderAmount ?? 0),
      soldAt: Number.isFinite(soldAt) ? new Date(soldAt).toISOString() : new Date().toISOString(),
      status: 'ok',
      from: 'integration',
      ...(details.customer?.name ? { customerName: String(details.customer.name).slice(0, 80) } : {}),
      createdAt: new Date().toISOString()
    };
    return { items: [...items, sale], result: true };
  });
  if (created)
    await mutateCollection<StoredConnection, true>(CONNECTIONS, (items) => ({
      items: items.map((item) =>
        item.businessId === businessId ? { ...item, ordersImported: (item.ordersImported ?? 0) + 1 } : item
      ),
      result: true
    }));
}

async function autoAcceptFor(businessId: string) {
  const [settings] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', businessId);
  return settings?.autoAcceptOrders === true;
}

/** Como o painel vê o vínculo: nunca leva token, verificador ou refresh token. */
export async function ifoodStatus(businessId: string): Promise<IfoodIntegrationStatus> {
  const connection = await connectionFor(businessId);
  const codeValid = connection?.userCodeExpiresAt && Date.parse(connection.userCodeExpiresAt) > Date.now();
  const status =
    connection?.status === 'pending_code' && !codeValid ? 'disconnected' : (connection?.status ?? 'disconnected');
  return {
    serverReady: ifoodConfigured(),
    pollingEnabled: ifoodPollingEnabled(),
    status,
    merchantId: connection?.merchantId,
    merchantName: connection?.merchantName,
    merchants: status === 'choose_merchant' ? connection?.merchants : undefined,
    ...(status === 'pending_code'
      ? {
          userCode: connection?.userCode,
          verificationUrl: connection?.verificationUrl,
          verificationUrlComplete: connection?.verificationUrlComplete,
          userCodeExpiresAt: connection?.userCodeExpiresAt
        }
      : {}),
    linkedAt: connection?.linkedAt,
    lastPollAt: connection?.lastPollAt,
    lastPollOk: connection?.lastPollOk,
    lastEventAt: connection?.lastEventAt,
    lastError: connection?.lastError,
    ordersImported: connection?.ordersImported ?? 0,
    autoAccept: await autoAcceptFor(businessId),
    ticketMode: ifoodAsTicket()
  };
}

type Outcome = { ok: true } | { error: string; status?: number };

/** Passo 1 do vínculo: pede ao iFood o código que a loja vai digitar no Portal do Parceiro. */
export async function startIfoodLink(businessId: string): Promise<Outcome> {
  if (!ifoodConfigured())
    return { error: 'O servidor ainda não tem as credenciais do aplicativo iFood. Fale com o suporte.', status: 503 };
  const current = await connectionFor(businessId);
  if (current?.status === 'connected')
    return { error: 'Esta loja já está vinculada ao iFood. Desvincule antes de vincular outra.', status: 409 };
  try {
    const code = await requestUserCode();
    await saveConnection(businessId, {
      status: 'pending_code',
      userCode: code.userCode,
      verificationUrl: code.verificationUrl,
      verificationUrlComplete: code.verificationUrlComplete,
      userCodeExpiresAt: new Date(Date.now() + (code.expiresIn || 600) * 1000).toISOString(),
      verifierEncrypted: encrypt(code.authorizationCodeVerifier),
      lastError: undefined
    });
    return { ok: true };
  } catch (error) {
    return {
      error: error instanceof IfoodApiError ? error.message : 'Não foi possível falar com o iFood.',
      status: 502
    };
  }
}

function tokenFields(token: IfoodToken, previousRefresh?: string): Partial<StoredConnection> {
  return {
    accessTokenEncrypted: encrypt(token.accessToken),
    // Se o iFood não mandar um refresh token novo, o anterior continua valendo.
    refreshTokenEncrypted: token.refreshToken ? encrypt(token.refreshToken) : previousRefresh,
    accessTokenExpiresAt: new Date(Date.now() + (token.expiresIn || 3 * 3600) * 1000).toISOString()
  };
}

/** Lojas que o token enxerga e qual delas fica vinculada (uma loja do iFood por estabelecimento). */
async function resolveMerchants(
  businessId: string,
  token: string
): Promise<Partial<StoredConnection> | { error: string }> {
  const merchants = (await listMerchants(token)).map((merchant) => ({
    id: merchant.id,
    name: merchant.name || merchant.corporateName || 'Loja iFood'
  }));
  if (!merchants.length)
    return { status: 'waiting_permission', merchants: [], merchantId: undefined, merchantName: undefined };
  const takenElsewhere = new Set(
    (await readCollection<StoredConnection>(CONNECTIONS))
      .filter((item) => item.businessId !== businessId && item.merchantId)
      .map((item) => item.merchantId)
  );
  const available = merchants.filter((merchant) => !takenElsewhere.has(merchant.id));
  if (!available.length)
    return { error: 'Esta loja do iFood já está vinculada a outro estabelecimento no Delivery das Quebradas.' };
  if (available.length === 1)
    return { status: 'connected', merchants: available, merchantId: available[0].id, merchantName: available[0].name };
  return { status: 'choose_merchant', merchants: available, merchantId: undefined, merchantName: undefined };
}

/** Passo 2 do vínculo: o código de autorização que o Portal do Parceiro mostrou à loja. */
export async function finishIfoodLink(businessId: string, rawCode: unknown): Promise<Outcome> {
  const authorizationCode = typeof rawCode === 'string' ? rawCode.trim().slice(0, 64) : '';
  if (!authorizationCode)
    return { error: 'Cole o código de autorização que o Portal do Parceiro mostrou.', status: 400 };
  const current = await connectionFor(businessId);
  const verifier = decrypt(current?.verifierEncrypted);
  if (
    current?.status !== 'pending_code' ||
    !verifier ||
    !current.userCodeExpiresAt ||
    Date.parse(current.userCodeExpiresAt) < Date.now() - 5 * 60_000
  ) {
    return {
      error: 'O código de vínculo expirou. Gere um novo e repita a autorização no Portal do Parceiro.',
      status: 400
    };
  }
  try {
    const token = await exchangeAuthorizationCode(authorizationCode, verifier);
    const merchants = await resolveMerchants(businessId, token.accessToken);
    if ('error' in merchants) return { error: merchants.error, status: 409 };
    await saveConnection(businessId, {
      ...tokenFields(token),
      ...merchants,
      verifierEncrypted: undefined,
      userCode: undefined,
      verificationUrl: undefined,
      verificationUrlComplete: undefined,
      userCodeExpiresAt: undefined,
      linkedAt: new Date().toISOString(),
      failures: 0,
      nextPollAt: undefined,
      lastError: undefined,
      lastPollOk: undefined
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof IfoodApiError && (error.status === 400 || error.status === 401))
      return {
        error: 'O iFood não aceitou o código. Confira se copiou o código de autorização inteiro (ele vale 5 minutos).',
        status: 400
      };
    return {
      error: error instanceof IfoodApiError ? error.message : 'Não foi possível concluir o vínculo com o iFood.',
      status: 502
    };
  }
}

/** Quando o token enxerga mais de uma loja: a escolhida passa a receber os pedidos. */
export async function chooseIfoodMerchant(businessId: string, merchantId: unknown): Promise<Outcome> {
  const current = await connectionFor(businessId);
  const merchant = current?.merchants?.find((item) => item.id === merchantId);
  if (!current || current.status !== 'choose_merchant' || !merchant)
    return { error: 'Escolha uma das lojas listadas.', status: 400 };
  const taken = (await readCollection<StoredConnection>(CONNECTIONS)).some(
    (item) => item.businessId !== businessId && item.merchantId === merchant.id
  );
  if (taken)
    return {
      error: 'Esta loja do iFood já está vinculada a outro estabelecimento no Delivery das Quebradas.',
      status: 409
    };
  await saveConnection(businessId, { status: 'connected', merchantId: merchant.id, merchantName: merchant.name });
  return { ok: true };
}

/** Desvincula: apaga os tokens daqui. A autorização também pode ser revogada no Portal do Parceiro. */
export async function unlinkIfood(businessId: string) {
  await mutateCollection<StoredConnection, true>(CONNECTIONS, (items) => ({
    items: items.filter((item) => item.businessId !== businessId),
    result: true
  }));
}

/* ---------- token de acesso ---------- */

const refreshing = new Map<string, Promise<string>>();

/**
 * Token válido da loja. Renovações simultâneas da mesma loja viram uma só: o refresh
 * token muda a cada renovação, e duas renovações ao mesmo tempo invalidariam uma à outra.
 */
async function accessToken(businessId: string, force = false): Promise<string> {
  const connection = await connectionFor(businessId);
  if (!connection) throw new IfoodApiError('A loja não está vinculada ao iFood.', 0);
  const current = decrypt(connection.accessTokenEncrypted);
  const expiresAt = Date.parse(connection.accessTokenExpiresAt ?? '');
  if (!force && current && expiresAt - Date.now() > TOKEN_MARGIN_MS) return current;

  const pending = refreshing.get(businessId);
  if (pending) return pending;
  const work = (async () => {
    const refreshToken = decrypt(connection.refreshTokenEncrypted);
    if (!refreshToken) {
      await saveConnection(businessId, {
        status: 'reauth',
        lastError: 'O vínculo com o iFood precisa ser refeito.',
        lastErrorAt: new Date().toISOString()
      });
      throw new IfoodApiError('O vínculo com o iFood precisa ser refeito.', 401);
    }
    try {
      const token = await refreshAccessToken(refreshToken);
      await saveConnection(businessId, tokenFields(token, connection.refreshTokenEncrypted));
      return token.accessToken;
    } catch (error) {
      // Refresh token vencido (168 h sem uso) ou autorização revogada no Portal: só vinculando de novo.
      if (error instanceof IfoodApiError && (error.status === 400 || error.status === 401 || error.status === 403)) {
        await saveConnection(businessId, {
          status: 'reauth',
          lastError: 'A autorização do iFood expirou ou foi revogada. Vincule a loja de novo.',
          lastErrorAt: new Date().toISOString()
        });
      }
      throw error;
    }
  })();
  refreshing.set(businessId, work);
  try {
    return await work;
  } finally {
    refreshing.delete(businessId);
  }
}

/** Chama o iFood com o token da loja; se o iFood responder 401, renova uma vez e tenta de novo. */
async function withToken<T>(businessId: string, call: (token: string) => Promise<T>): Promise<T> {
  try {
    return await call(await accessToken(businessId));
  } catch (error) {
    if (!(error instanceof IfoodApiError) || error.status !== 401) throw error;
    return call(await accessToken(businessId, true));
  }
}

/* ---------- pedidos ---------- */

const externalIdOf = (ifoodOrderId: string) => `ifood:${ifoodOrderId}`;

async function localOrder(businessId: string, ifoodOrderId: string) {
  return (await readCollectionBy<StorefrontOrder>(ORDERS, 'businessId', businessId)).find(
    (order) => order.externalId === externalIdOf(ifoodOrderId)
  );
}

/** Atualiza só os dados do iFood (e campos extras) de um pedido, sem passar pelas regras de etapa. */
async function patchIfood(orderId: string, changes: Partial<IfoodOrderInfo>, extra: Partial<StorefrontOrder> = {}) {
  const updated = await mutateCollection<StorefrontOrder, StorefrontOrder>(ORDERS, (orders) => {
    const index = orders.findIndex((item) => item.id === orderId);
    if (index < 0 || !orders[index].ifood) return null;
    const next = [...orders];
    next[index] = { ...orders[index], ...extra, ifood: { ...orders[index].ifood!, ...changes } };
    return { items: next, result: next[index] };
  });
  if (updated) publishLiveEvent(updated.businessId, 'orders');
  return updated;
}

/** Pedidos cuja mudança de etapa veio do próprio iFood: não são devolvidos ao iFood. */
const changingFromIfood = new Set<string>();

async function applyStatusFromIfood(
  order: StorefrontOrder,
  status: StorefrontOrderStatus,
  extra: (current: StorefrontOrder) => Partial<StorefrontOrder> | null = () => ({})
) {
  const business = await findOne<Business>('businesses', order.businessId);
  if (!business) return null;
  changingFromIfood.add(order.id);
  try {
    return await changeOrderStatus(business, order.id, status, extra);
  } finally {
    changingFromIfood.delete(order.id);
  }
}

/** Data plausível do pedido: a do iFood, se for das últimas 48 horas. */
function placedAt(value: string | undefined) {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) && time <= Date.now() + 60_000 && Date.now() - time < 48 * 3_600_000
    ? new Date(time).toISOString()
    : new Date().toISOString();
}

/**
 * Traz o pedido do iFood para o quadro (uma vez só, pelo externalId). Com o aceite
 * automático ligado, já entra em preparo e é confirmado no iFood. Devolve o pedido local.
 */
export async function importIfoodOrder(businessId: string, ifoodOrderId: string): Promise<StorefrontOrder> {
  const existing = await localOrder(businessId, ifoodOrderId);
  if (existing) return existing;
  const details = await withToken(businessId, (token) => orderDetails(token, ifoodOrderId));
  const catalog = await readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId);
  const autoAccept = await autoAcceptFor(businessId);
  const mapped = mapIfoodOrder(details, catalog);
  const scheduledLater = Boolean(mapped.scheduledFor && Date.parse(mapped.scheduledFor) > Date.now() + 60 * 60_000);
  // Agendado para daqui a mais de uma hora espera na coluna de novos; o PDV aceita quando chegar a hora.
  const status: StorefrontOrderStatus = autoAccept && !scheduledLater ? 'preparing' : 'waiting';
  const createdAt = placedAt(details.createdAt);
  const now = new Date().toISOString();

  const ticketSince = await ticketPeriodFor(businessId);
  const outcome = await mutateCollection<StorefrontOrder, { order: StorefrontOrder; created: boolean }>(
    ORDERS,
    (orders) => {
      const already = orders.find((item) => item.businessId === businessId && item.externalId === mapped.externalId);
      if (already) return { items: orders, result: { order: already, created: false } };
      const order: StorefrontOrder = {
        ...mapped,
        id: randomUUID(),
        publicToken: randomUUID().replace(/-/g, ''),
        businessId,
        orderNumber: nextOrderNumber(orders, businessId),
        ...(() => {
          const ticketNumber = nextTicketNumber(orders, businessId, ticketSince);
          return ticketNumber ? { ticketNumber } : {};
        })(),
        status,
        acceptedAt: status === 'preparing' ? now : undefined,
        createdAt,
        updatedAt: now
      };
      return { items: [...orders, order], result: { order, created: true } };
    }
  );
  if (!outcome) throw new Error('Não foi possível gravar o pedido do iFood.');
  if (!outcome.created) return outcome.order;

  await recordOrderEffects(outcome.order);
  // Aceite automático: o pedido já entra em preparo sem passar pela mudança de etapa, então baixa o estoque aqui
  // (o aviso ao cliente é do próprio iFood).
  if (status === 'preparing') {
    const business = await findOne<Business>('businesses', businessId);
    if (business) await applyOrderEffects(business, outcome.order, { notify: false });
  }
  await mutateCollection<StoredConnection, true>(CONNECTIONS, (items) => ({
    items: items.map((item) =>
      item.businessId === businessId ? { ...item, ordersImported: (item.ordersImported ?? 0) + 1 } : item
    ),
    result: true
  }));
  publishLiveEvent(businessId, 'orders');
  // Aceite automático: confirma no iFood (agendado também precisa ser confirmado logo). Falha aqui não desfaz a importação.
  if (autoAccept)
    return (await pushStageToIfood(outcome.order, { confirmOnly: status === 'waiting' })) ?? outcome.order;
  return outcome.order;
}

/** Motivo do PDV → código de cancelamento do iFood mais próximo (o lojista pode escolher outro). */
const CANCEL_CODE_FOR: Partial<Record<CancelReasonId, string>> = {
  out_of_stock: '503',
  out_of_area: '506',
  store_busy: '509',
  duplicate: '502',
  payment_not_confirmed: '501'
};

/** Motivos comuns do iFood, usados quando a lista do próprio pedido não pode ser consultada. */
export const FALLBACK_CANCELLATION_REASONS: IfoodCancellationReason[] = [
  { cancelCodeId: '501', description: 'Problemas de sistema' },
  { cancelCodeId: '502', description: 'Pedido em duplicidade' },
  { cancelCodeId: '503', description: 'Item indisponível' },
  { cancelCodeId: '504', description: 'Restaurante sem motoboy' },
  { cancelCodeId: '505', description: 'Cardápio desatualizado' },
  { cancelCodeId: '506', description: 'Pedido fora da área de entrega' },
  { cancelCodeId: '507', description: 'Cliente golpista / trote' },
  { cancelCodeId: '508', description: 'Fora do horário do delivery' },
  { cancelCodeId: '509', description: 'Dificuldades internas do restaurante' },
  { cancelCodeId: '511', description: 'Área de risco' },
  { cancelCodeId: '512', description: 'Restaurante abrirá mais tarde' },
  { cancelCodeId: '513', description: 'Restaurante fechou mais cedo' }
];

export async function ifoodCancellationReasons(
  businessId: string,
  orderId: string
): Promise<
  { reasons: IfoodCancellationReason[]; fallback: boolean; suggested?: string } | { error: string; status: number }
> {
  const order = await findOne<StorefrontOrder>(ORDERS, orderId);
  if (!order || order.businessId !== businessId || !order.ifood)
    return { error: 'Pedido do iFood não encontrado.', status: 404 };
  try {
    const reasons = await withToken(businessId, (token) => cancellationReasons(token, order.ifood!.orderId));
    if (reasons.length) return { reasons, fallback: false };
  } catch {
    /* sem a lista do iFood, oferece os motivos comuns */
  }
  return { reasons: FALLBACK_CANCELLATION_REASONS, fallback: true };
}

const failureText = (error: unknown) =>
  error instanceof IfoodApiError ? error.message : 'Falha inesperada ao falar com o iFood.';

/**
 * Leva ao iFood a etapa atual do pedido. Cada ação é feita uma vez (fica registrada
 * no pedido); se o iFood falhar, o pedido guarda o aviso e o PDV mostra, sem travar.
 */
export async function pushStageToIfood(
  order: StorefrontOrder,
  options: { cancellationCode?: string; confirmOnly?: boolean } = {}
): Promise<StorefrontOrder | null> {
  const info = order.ifood;
  if (!info) return null;
  const done: Partial<IfoodOrderInfo> = {};
  const step = async (
    action: IfoodOrderAction,
    field: 'confirmedAt' | 'preparationStartedAt' | 'readyAt' | 'dispatchedAt'
  ) => {
    if (info[field] || done[field]) return;
    await withToken(order.businessId, (token) => orderAction(token, info.orderId, action));
    done[field] = new Date().toISOString();
  };
  try {
    if (info.status === 'CANCELLED' || info.status === 'CONCLUDED') return order;
    const ownDelivery = info.orderType === 'DELIVERY' && info.deliveredBy === 'MERCHANT';
    if (order.status === 'cancelled') {
      if (info.cancelledByIfood || info.cancelRequestedAt) return order;
      const available = await ifoodCancellationReasons(order.businessId, order.id);
      const reasons = 'reasons' in available ? available.reasons : FALLBACK_CANCELLATION_REASONS;
      const wanted = options.cancellationCode || (order.cancelReason ? CANCEL_CODE_FOR[order.cancelReason] : undefined);
      const reason =
        reasons.find((item) => item.cancelCodeId === wanted) ??
        reasons.find((item) => item.cancelCodeId === '509') ??
        reasons[0];
      await withToken(order.businessId, (token) =>
        requestCancellation(token, info.orderId, reason.cancelCodeId, reason.description)
      );
      Object.assign(done, { cancelRequestedAt: new Date().toISOString(), cancellationCode: reason.cancelCodeId });
    } else if (order.status !== 'waiting' || options.confirmOnly) {
      await step('confirm', 'confirmedAt');
      if (!options.confirmOnly && order.status !== 'waiting') {
        // Iniciar preparo é opcional no iFood: se falhar, o pedido segue (só registra o aviso).
        if (order.status === 'preparing')
          await step('startPreparation', 'preparationStartedAt').catch((error) => {
            done.notice = `O iFood não registrou o início do preparo: ${failureText(error)}`;
          });
        // Pronto: o entregador do iFood (ou o cliente, na retirada) já pode buscar. Na entrega própria, o iFood só
        // fica sabendo quando o pedido sai (despacho).
        if (order.status === 'ready' && !ownDelivery) await step('readyToPickup', 'readyAt');
        if (order.status === 'delivery' || order.status === 'finished')
          await (ownDelivery ? step('dispatch', 'dispatchedAt') : step('readyToPickup', 'readyAt'));
      }
    }
    return await patchIfood(order.id, { ...done, syncError: undefined, syncErrorAt: undefined });
  } catch (error) {
    if (!(error instanceof IfoodApiError)) void reportServerError(error, 'ifood:sincronizar-etapa');
    console.warn(`[deliverydq] iFood: pedido #${order.orderNumber} não sincronizou:`, failureText(error));
    const what = order.status === 'cancelled' ? 'O cancelamento não chegou ao iFood' : 'A etapa não chegou ao iFood';
    return patchIfood(order.id, {
      ...done,
      syncError: `${what}: ${failureText(error)} Tente de novo ou use o Gestor de Pedidos do iFood.`,
      syncErrorAt: new Date().toISOString()
    });
  }
}

/** "Tentar de novo" do PDV para um pedido com aviso de sincronização. */
export async function retryIfoodSync(businessId: string, orderId: string) {
  const order = await findOne<StorefrontOrder>(ORDERS, orderId);
  if (!order || order.businessId !== businessId || !order.ifood) return null;
  return pushStageToIfood(order, { cancellationCode: order.ifood.cancellationCode });
}

/** Resposta da loja a um pedido de cancelamento/reembolso feito pelo cliente no app do iFood. */
export async function answerIfoodDispute(
  businessId: string,
  orderId: string,
  accept: boolean
): Promise<StorefrontOrder | { error: string; status: number }> {
  const order = await findOne<StorefrontOrder>(ORDERS, orderId);
  const dispute = order?.ifood?.dispute;
  if (!order || order.businessId !== businessId || !dispute)
    return { error: 'Não há solicitação do cliente aberta para este pedido.', status: 404 };
  try {
    await withToken(businessId, (token) =>
      answerDispute(
        token,
        dispute.id,
        accept,
        accept ? 'Solicitação aceita pela loja' : 'Pedido já em preparo ou entregue'
      )
    );
  } catch (error) {
    return { error: `Não foi possível responder ao iFood: ${failureText(error)}`, status: 502 };
  }
  return (
    (await patchIfood(order.id, {
      dispute: undefined,
      notice: accept
        ? 'Você aceitou a solicitação do cliente. O iFood confirma o cancelamento em instantes.'
        : 'Você recusou a solicitação do cliente no iFood.'
    })) ?? order
  );
}

/* ---------- eventos ---------- */

const FULL_CODES: Record<string, string> = {
  PLC: 'PLACED',
  CFM: 'CONFIRMED',
  RTP: 'READY_TO_PICKUP',
  DSP: 'DISPATCHED',
  CON: 'CONCLUDED',
  CAN: 'CANCELLED',
  CAR: 'CANCELLATION_REQUESTED',
  CARF: 'CANCELLATION_REQUEST_FAILED',
  HSD: 'HANDSHAKE_DISPUTE',
  HSS: 'HANDSHAKE_SETTLEMENT'
};
const fullCode = (event: IfoodEvent) =>
  event.fullCode?.toUpperCase() || FULL_CODES[event.code?.toUpperCase()] || event.code?.toUpperCase() || '';
const meta = (event: IfoodEvent, ...keys: string[]) => {
  for (const key of keys) {
    const value = event.metadata?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 300);
  }
  return undefined;
};

/**
 * Aplica um evento ao pedido local. Lança se não conseguir gravar: o evento fica sem
 * acknowledgment e volta no próximo polling.
 */
export async function handleIfoodEvent(businessId: string, event: IfoodEvent) {
  const code = fullCode(event);
  if (!event.orderId || code === 'KEEPALIVE') return;
  // Modo só CRM (padrão): vira venda do iFood no CRM, sem comanda. Pedido que já era comanda termina como comanda.
  if (!ifoodAsTicket() && !(await localOrder(businessId, event.orderId)))
    return recordIfoodSale(businessId, event.orderId, code);
  // Fim de pedido que nunca passou por aqui (de antes do vínculo): nada a mostrar.
  if ((code === 'CANCELLED' || code === 'CONCLUDED') && !(await localOrder(businessId, event.orderId))) return;
  const order = await importIfoodOrder(businessId, event.orderId);
  const info = order.ifood!;
  const at = event.createdAt || new Date().toISOString();

  switch (code) {
    case 'PLACED':
      return;
    case 'CONFIRMED':
      await patchIfood(order.id, { status: code, confirmedAt: info.confirmedAt ?? at });
      // Confirmado fora daqui (Gestor de Pedidos do iFood): o quadro acompanha.
      if (order.status === 'waiting' && !order.scheduledFor) await applyStatusFromIfood(order, 'preparing');
      return;
    case 'READY_TO_PICKUP':
      await patchIfood(order.id, { status: code, readyAt: info.readyAt ?? at });
      // Marcado como pronto fora daqui (Gestor do iFood): o quadro acompanha.
      if (order.status === 'waiting' || order.status === 'preparing') await applyStatusFromIfood(order, 'ready');
      return;
    case 'DISPATCHED':
      await patchIfood(order.id, { status: code, dispatchedAt: info.dispatchedAt ?? at });
      if (order.status === 'waiting' || order.status === 'preparing' || order.status === 'ready')
        await applyStatusFromIfood(order, 'delivery');
      return;
    case 'CONCLUDED':
      await patchIfood(order.id, { status: code });
      if (order.status !== 'finished' && order.status !== 'cancelled') await applyStatusFromIfood(order, 'finished');
      return;
    case 'CANCELLATION_REQUESTED':
      return;
    case 'CANCELLED': {
      const requestedHere = Boolean(info.cancelRequestedAt);
      const reason = meta(event, 'CANCEL_REASON', 'reason', 'cancelReason', 'REASON', 'description');
      const origin = meta(event, 'CANCEL_ORIGIN', 'origin', 'CANCELLATION_ORIGIN');
      const notice = requestedHere
        ? 'O iFood confirmou o cancelamento.'
        : `Pedido cancelado ${origin === 'CONSUMER' ? 'pelo cliente no iFood' : 'pelo iFood'}${reason ? `: ${reason}` : '.'}`;
      await patchIfood(order.id, {
        status: code,
        cancelledByIfood: !requestedHere,
        notice,
        dispute: undefined,
        syncError: undefined
      });
      if (order.status !== 'cancelled') {
        await applyStatusFromIfood(order, 'cancelled', () => ({
          cancelReason: 'other',
          cancelMessage: notice,
          cancelledAt: at
        }));
      }
      return;
    }
    case 'CANCELLATION_REQUEST_FAILED': {
      const reason = meta(event, 'CANCEL_REASON', 'reason', 'message', 'description');
      const back = info.cancelPreviousStatus ?? 'preparing';
      await patchIfood(order.id, {
        status: code,
        cancelRequestedAt: undefined,
        notice: `O iFood recusou o cancelamento${reason ? `: ${reason}` : ''}. O pedido voltou para o quadro.`
      });
      if (order.status === 'cancelled') await applyStatusFromIfood(order, back);
      return;
    }
    case 'HANDSHAKE_DISPUTE': {
      const id = meta(event, 'disputeId', 'id') ?? event.id;
      await patchIfood(order.id, {
        dispute: {
          id,
          action: meta(event, 'action', 'handshakeType'),
          message: meta(event, 'message'),
          expiresAt: meta(event, 'expiresAt'),
          timeoutAction: meta(event, 'timeoutAction'),
          createdAt: at
        },
        notice: 'O cliente pediu o cancelamento pelo iFood. Responda antes do prazo.'
      });
      return;
    }
    case 'HANDSHAKE_SETTLEMENT':
      await patchIfood(order.id, {
        dispute: undefined,
        notice: `Solicitação do cliente encerrada no iFood${meta(event, 'status', 'result') ? ` (${meta(event, 'status', 'result')})` : ''}.`
      });
      return;
    default:
      return;
  }
}

/* ---------- worker de polling ---------- */

const ordered = (events: IfoodEvent[]) =>
  [...new Map(events.filter((event) => event?.id).map((event) => [event.id, event])).values()].sort((a, b) =>
    (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
  );

/** Uma consulta de eventos de uma loja. Devolve quantos eventos foram processados (e confirmados). */
export async function pollIfoodConnection(businessId: string): Promise<number> {
  let connection = await connectionFor(businessId);
  if (!connection) return 0;
  const now = new Date();
  if (connection.status === 'waiting_permission') {
    if (connection.lastPollAt && now.getTime() - Date.parse(connection.lastPollAt) < PERMISSION_RETRY_MS) return 0;
    // A permissão nova só aparece num token novo.
    const token = await accessToken(businessId, true);
    const merchants = await resolveMerchants(businessId, token);
    await saveConnection(
      businessId,
      'error' in merchants
        ? { lastPollAt: now.toISOString(), lastError: merchants.error }
        : { ...merchants, lastPollAt: now.toISOString() }
    );
    connection = await connectionFor(businessId);
    if (connection?.status !== 'connected') return 0;
  }
  if (connection.status !== 'connected' || !connection.merchantId) return 0;

  const merchantId = connection.merchantId;
  const events = ordered(await withToken(businessId, (token) => pollEvents(token, merchantId)));
  const handled: string[] = [];
  let lastError: string | undefined;
  for (const event of events) {
    try {
      if (!event.merchantId || event.merchantId === merchantId) await handleIfoodEvent(businessId, event);
      handled.push(event.id);
    } catch (error) {
      // Sem acknowledgment: o iFood devolve o evento no próximo polling.
      lastError = `Pedido do iFood não importado: ${failureText(error)}`;
      if (!(error instanceof IfoodApiError)) void reportServerError(error, 'ifood:evento');
    }
  }
  if (handled.length) await withToken(businessId, (token) => acknowledgeEvents(token, handled));
  await saveConnection(businessId, {
    lastPollAt: now.toISOString(),
    lastPollOk: !lastError,
    lastError,
    lastErrorAt: lastError ? now.toISOString() : connection.lastErrorAt,
    failures: 0,
    nextPollAt: undefined,
    ...(events.length ? { lastEventAt: now.toISOString() } : {})
  });
  return handled.length;
}

/** Uma rodada para todas as lojas vinculadas. Uma loja com problema não atrapalha as outras. */
export async function runIfoodPollingCycle(now = Date.now()) {
  const due = (await readCollection<StoredConnection>(CONNECTIONS)).filter(
    (item) =>
      (item.status === 'connected' || item.status === 'waiting_permission') &&
      (!item.nextPollAt || Date.parse(item.nextPollAt) <= now)
  );
  let failed = 0;
  const queue = [...due];
  await Promise.all(
    Array.from({ length: Math.min(POLL_CONCURRENCY, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const businessId = next.businessId;
        try {
          await pollIfoodConnection(businessId);
        } catch (error) {
          failed++;
          // Falha de rede ou do iFood: espera um pouco mais a cada falha seguida (até 5 minutos).
          const failures = (next.failures ?? 0) + 1;
          const wait = Math.min(MAX_BACKOFF_MS, POLL_INTERVAL_MS * 2 ** (failures - 1));
          const status =
            error instanceof IfoodApiError && error.status === 429
              ? 'Limite de requisições do iFood'
              : failureText(error);
          await saveConnection(businessId, {
            lastPollAt: new Date(now).toISOString(),
            lastPollOk: false,
            lastError: status,
            lastErrorAt: new Date(now).toISOString(),
            failures,
            nextPollAt: failures > 1 ? new Date(now + wait).toISOString() : undefined
          }).catch(() => undefined);
          if (!(error instanceof IfoodApiError)) void reportServerError(error, 'ifood:polling');
        }
      }
    })
  );
  return { polled: due.length, failed };
}

let pollTimer: NodeJS.Timeout | undefined;

/**
 * Liga o polling no processo do servidor (uma rodada a cada 30 s para todas as lojas).
 * Desligado sem as credenciais do aplicativo ou com IFOOD_POLLING=0. Nunca derruba o servidor.
 */
export function startIfoodWorker(intervalMs = POLL_INTERVAL_MS) {
  if (!ifoodPollingEnabled() || pollTimer) return Boolean(pollTimer);
  const tick = async () => {
    const started = Date.now();
    try {
      await runIfoodPollingCycle(started);
    } catch (error) {
      console.warn('[deliverydq] iFood: rodada de polling falhou:', (error as Error)?.message);
    }
    // Intervalo contado do início da rodada: a cadência de 30 s se mantém mesmo com muitas lojas.
    pollTimer = setTimeout(tick, Math.max(1_000, intervalMs - (Date.now() - started)));
    pollTimer.unref();
  };
  pollTimer = setTimeout(tick, 5_000);
  pollTimer.unref();
  return true;
}

export function stopIfoodWorker() {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = undefined;
}

/* ---------- pausa por excesso de pedidos ---------- */

/**
 * Pausa a loja no iFood até `until` (freio automático da cozinha cheia). Devolve o id da pausa, ou null quando a
 * loja não tem iFood vinculado. O iFood reabre sozinho no fim do período.
 */
export async function pauseIfoodUntil(businessId: string, until: Date, description: string) {
  const connection = await connectionFor(businessId);
  if (!ifoodConfigured() || !connection?.merchantId) return null;
  const id = randomUUID();
  const merchantId = connection.merchantId;
  await withToken(businessId, (token) =>
    createInterruption(token, merchantId, {
      id,
      description: description.slice(0, 100),
      start: new Date().toISOString(),
      end: until.toISOString()
    })
  );
  return id;
}

/** Encerra antes do fim uma pausa criada por pauseIfoodUntil. */
export async function resumeIfood(businessId: string, interruptionId: string) {
  const connection = await connectionFor(businessId);
  if (!ifoodConfigured() || !connection?.merchantId) return;
  const merchantId = connection.merchantId;
  await withToken(businessId, (token) => deleteInterruption(token, merchantId, interruptionId));
}

/* ---------- PDV → iFood ---------- */

onOrderChange(async ({ order, previousStatus, cancellationCode }) => {
  // Conferido antes de qualquer espera: a marca de "mudança vinda do iFood" só vale durante a gravação.
  if (order.source !== 'ifood' || !order.ifood || changingFromIfood.has(order.id)) return;
  let current = order;
  // Guarda a etapa anterior ao cancelamento: se o iFood recusar, o pedido volta para ela.
  if (order.status === 'cancelled' && previousStatus !== 'cancelled')
    current = (await patchIfood(order.id, { cancelPreviousStatus: previousStatus })) ?? order;
  await pushStageToIfood(current, { cancellationCode });
});
