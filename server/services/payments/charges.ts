import { customerOrderNumber } from '../../../src/utils/avisos';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  OnlinePaymentProvider,
  OnlinePaymentStatus,
  OrderOnlinePayment,
  StorefrontOrder
} from '../../../src/types';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../../database/repository';
import { notifyOrderPaid } from '../orderHooks';
import { publishLiveEvent } from '../liveEvents';
import { reportError } from '../errorReports';
import { validCpf, validCnpj } from '../fiscal/nfce';
import {
  GatewayError,
  mpCancelOrder,
  mpCancelPayment,
  mpCreatePix,
  mpCreatePointOrder,
  mpGetOrder,
  mpGetPayment,
  mpOrderStatus,
  mpPaymentStatus,
  mpRefundOrder,
  mpRefundPayment,
  mpValidSignature
} from './mercadoPago';
import {
  asaasCreatePix,
  asaasCustomer,
  asaasDeletePayment,
  asaasFindByReference,
  asaasGetPayment,
  asaasPixQrCode,
  asaasRefund,
  asaasStatus
} from './asaas';
import {
  activePixProvider,
  gatewaySettingsByWebhookKey,
  gatewaySettingsFor,
  pointReady,
  type GatewaySettings
} from './settings';

/**
 * Cobranças online dos pedidos: Pix automático (Mercado Pago ou Asaas) e maquininha
 * (Mercado Pago Point). Regras que valem para tudo aqui:
 * - o valor é sempre o total do pedido gravado no servidor, em centavos;
 * - uma cobrança ativa por pedido: a vaga é reservada numa transação antes de chamar o
 *   provedor, e a chave de idempotência é a mesma em cada nova tentativa da mesma vaga;
 * - aviso de pagamento (webhook) nunca é confiado: só serve para consultarmos o provedor.
 */
const CHARGES = 'online-payments';
export const PIX_TTL_MS = 5 * 60_000;
export const POINT_TTL_MS = 10 * 60_000;
/** Reserva "criando" mais antiga que isto é de uma tentativa que caiu no meio: pode tentar de novo. */
const CREATING_STALE_MS = 2 * 60_000;
/** Intervalo mínimo entre consultas ao provedor por cobrança (reserva caso o webhook falhe). */
export const PIX_CHECK_INTERVAL_MS = 20_000;
export const POINT_CHECK_INTERVAL_MS = 3_000;

export type OnlineCharge = {
  id: string;
  businessId: string;
  orderId: string;
  orderNumber: number;
  provider: OnlinePaymentProvider;
  kind: 'pix' | 'point';
  attempt: number;
  idempotencyKey: string;
  externalReference: string;
  providerId?: string;
  amountCents: number;
  status: OnlinePaymentStatus;
  /** Pix copia e cola. */
  code?: string;
  expiresAt?: string;
  method?: 'credit_card' | 'debit_card';
  terminalId?: string;
  /** Asaas: o CPF/CNPJ do pagador é obrigatório para criar o cliente; fica só aqui, nunca vai para o cardápio. */
  payerDocument?: string;
  providerStatus?: string;
  message?: string;
  paidAt?: string;
  paidCents?: number;
  refundedAt?: string;
  lastCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export const toCents = (value: number) => Math.round(value * 100);
const nowIso = () => new Date().toISOString();

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Falha inesperada no provedor de pagamento.';

/** Registra no monitoramento (erros iguais viram um registro só, com contador). */
function report(provider: OnlinePaymentProvider, what: string, error: unknown) {
  const stack = error instanceof GatewayError ? undefined : (error as Error)?.stack;
  void reportError({
    source: 'server',
    message: `Pagamento online (${provider}) · ${what}: ${errorMessage(error)}`,
    stack,
    url: 'pagamentos'
  });
}

/** Situação valendo agora: Pix pendente que passou do prazo conta como expirado. */
export function effectiveStatus(
  charge: Pick<OnlineCharge, 'status' | 'expiresAt'>,
  now = Date.now()
): OnlinePaymentStatus {
  if (
    (charge.status === 'pending' || charge.status === 'creating') &&
    charge.expiresAt &&
    Date.parse(charge.expiresAt) <= now
  )
    return 'expired';
  return charge.status;
}

export async function chargesForOrder(businessId: string, orderId: string, kind?: OnlineCharge['kind']) {
  return (await readCollectionBy<OnlineCharge>(CHARGES, 'businessId', businessId))
    .filter((item) => item.orderId === orderId && (!kind || item.kind === kind))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.attempt - b.attempt);
}

const latestOf = (charges: OnlineCharge[]) => charges[charges.length - 1];

async function updateCharge(id: string, changes: Partial<OnlineCharge>) {
  return mutateCollection<OnlineCharge, OnlineCharge>(CHARGES, (items) => {
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const next = [...items];
    next[index] = { ...items[index], ...changes, updatedAt: nowIso() };
    return { items: next, result: next[index] };
  });
}

const summaryOf = (charge: OnlineCharge): OrderOnlinePayment => ({
  provider: charge.provider,
  kind: charge.kind,
  status: charge.status,
  amount: charge.amountCents / 100,
  expiresAt: charge.expiresAt,
  paidAt: charge.paidAt,
  refundedAt: charge.refundedAt,
  method: charge.method,
  message: charge.message
});

/**
 * Leva a situação da cobrança para o pedido (resumo, paidAt) e avisa o PDV ao vivo.
 * Um pedido pago não "volta" para pendente por causa de outra cobrança; só o estorno muda isso.
 */
async function syncOrder(charge: OnlineCharge) {
  const updated = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
    const index = orders.findIndex((item) => item.id === charge.orderId && item.businessId === charge.businessId);
    if (index < 0) return null;
    const order = orders[index];
    const refundStatus = charge.status === 'refunded' || charge.status === 'refund_pending';
    if (order.onlinePayment?.status === 'paid' && charge.status !== 'paid' && !refundStatus) return null;
    const next: StorefrontOrder = { ...order, onlinePayment: summaryOf(charge) };
    // Pago pelo menos o total do pedido: marca como pago (com a hora do provedor).
    if (charge.status === 'paid' && (charge.paidCents ?? charge.amountCents) >= toCents(order.total))
      next.paidAt = order.paidAt ?? charge.paidAt ?? nowIso();
    else if (charge.status === 'paid')
      next.onlinePayment = {
        ...next.onlinePayment!,
        message: `Pago ${((charge.paidCents ?? 0) / 100).toFixed(2).replace('.', ',')}, diferente do total do pedido: confira antes de confirmar.`
      };
    if (charge.status === 'refunded') next.paidAt = undefined;
    const list = [...orders];
    list[index] = next;
    return { items: list, result: next };
  });
  if (updated) publishLiveEvent(charge.businessId, 'orders');
  if (updated?.awaitingPayment && updated.paidAt) notifyOrderPaid(updated);
  return updated;
}

/** Grava a situação vinda do provedor. Sem mudança, só registra a hora da consulta. */
async function applyStatus(
  charge: OnlineCharge,
  status: OnlinePaymentStatus,
  details: { providerStatus?: string; paidCents?: number; paidAt?: string; message?: string } = {}
) {
  const changed = status !== charge.status;
  const changes: Partial<OnlineCharge> = {
    status,
    providerStatus: details.providerStatus ?? charge.providerStatus,
    lastCheckedAt: nowIso()
  };
  if (status === 'paid')
    Object.assign(changes, {
      paidAt: charge.paidAt ?? details.paidAt ?? nowIso(),
      paidCents: details.paidCents ?? charge.paidCents ?? charge.amountCents,
      message: undefined
    });
  if (status === 'refunded') changes.refundedAt = charge.refundedAt ?? nowIso();
  if (details.message !== undefined) changes.message = details.message;
  const saved = (await updateCharge(charge.id, changes)) ?? { ...charge, ...changes };
  if (changed || details.message !== undefined) await syncOrder(saved);
  return saved;
}

/* ---------- consulta ao provedor ---------- */

type ProviderView = { status: OnlinePaymentStatus; providerStatus?: string; paidCents?: number; paidAt?: string };

async function queryProvider(settings: GatewaySettings, charge: OnlineCharge): Promise<ProviderView> {
  if (!charge.providerId) throw new GatewayError('Cobrança sem identificador no provedor.');
  if (charge.provider === 'mercadopago' && charge.kind === 'pix') {
    const payment = await mpGetPayment(settings.mercadoPago.accessToken, charge.providerId);
    return {
      status: mpPaymentStatus(payment.status),
      providerStatus: payment.status,
      paidCents: typeof payment.transaction_amount === 'number' ? toCents(payment.transaction_amount) : undefined,
      paidAt: payment.date_approved
    };
  }
  if (charge.provider === 'mercadopago') {
    const order = await mpGetOrder(settings.mercadoPago.accessToken, charge.providerId);
    const paid = order.transactions?.payments?.[0]?.amount;
    return {
      status: mpOrderStatus(order.status),
      providerStatus: order.status_detail ? `${order.status}/${order.status_detail}` : order.status,
      paidCents: paid ? toCents(Number(paid)) : undefined
    };
  }
  const payment = await asaasGetPayment(settings.asaas, charge.providerId);
  return {
    status: asaasStatus(payment),
    providerStatus: payment.deleted ? 'DELETED' : payment.status,
    paidCents: typeof payment.value === 'number' ? toCents(payment.value) : undefined
  };
}

/**
 * Consulta o provedor e atualiza a cobrança. Sem `force`, respeita o intervalo mínimo
 * entre consultas (a vaga da consulta é reservada na transação: dois pedidos de consulta
 * ao mesmo tempo viram uma chamada só).
 */
export async function refreshCharge(charge: OnlineCharge, options: { force?: boolean; minIntervalMs?: number } = {}) {
  if (!charge.providerId || ['refunded', 'cancelled', 'failed'].includes(charge.status)) return charge;
  const interval = options.minIntervalMs ?? (charge.kind === 'point' ? POINT_CHECK_INTERVAL_MS : PIX_CHECK_INTERVAL_MS);
  const claimed = await mutateCollection<OnlineCharge, OnlineCharge>(CHARGES, (items) => {
    const index = items.findIndex((item) => item.id === charge.id);
    if (index < 0) return null;
    const last = items[index].lastCheckedAt ? Date.parse(items[index].lastCheckedAt!) : 0;
    if (!options.force && Date.now() - last < interval) return null;
    const next = [...items];
    next[index] = { ...items[index], lastCheckedAt: nowIso() };
    return { items: next, result: next[index] };
  });
  if (!claimed) return charge;
  const settings = await gatewaySettingsFor(charge.businessId);
  try {
    const view = await queryProvider(settings, claimed);
    // Um Pix que expirou do nosso lado continua "pendente" no Asaas: só o pagamento muda alguma coisa.
    if (view.status === 'pending' && claimed.status !== 'pending') return claimed;
    return await applyStatus(claimed, view.status, view);
  } catch (error) {
    if (options.force) throw error;
    return claimed;
  }
}

/* ---------- Pix automático ---------- */

export type PixChargeOutcome =
  | { charge: OnlineCharge }
  | { error: string; code: 'not_configured' | 'not_chargeable' | 'document_required' | 'provider_failed' };

const chargeable = (order: StorefrontOrder) =>
  order.payment === 'pix' && !order.paidAt && order.status !== 'cancelled' && !order.totalPending && order.total > 0;

/** Documento do pagador (Asaas): CPF ou CNPJ válidos, só dígitos. */
export function cleanPayerDocument(value: unknown) {
  const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
  return validCpf(digits) || validCnpj(digits) ? digits : '';
}

/** E-mail do pagador: o Mercado Pago exige um e-mail e o cardápio não pede, então vai um endereço do pedido. */
function payerEmail(order: StorefrontOrder) {
  let host = 'maispedido.ai';
  try {
    host =
      new URL(process.env.PUBLIC_APP_URL?.trim() || 'https://maispedido.ai').hostname.replace(/^www\./, '') || host;
  } catch {
    /* mantém o padrão */
  }
  if (!host.includes('.') || /^[\d.]+$/.test(host)) host = 'maispedido.ai';
  return `pedido${order.orderNumber}.${order.id.slice(0, 8)}@${host}`;
}

/** URL de aviso por pagamento (só com endereço público https; senão vale a URL cadastrada na aplicação). */
function notificationUrl(settings: GatewaySettings) {
  const base = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '');
  return base?.startsWith('https://') && settings.webhookKey
    ? `${base}/api/payments/webhooks/mercadopago/${settings.webhookKey}?source_news=webhooks`
    : undefined;
}

/** Tira do caminho um Pix que vai ser substituído: confere se não foi pago e cancela no provedor. */
async function retirePix(settings: GatewaySettings, charge: OnlineCharge) {
  if (charge.providerId && charge.status === 'pending') {
    const checked = await refreshCharge(charge, { force: true }).catch(() => charge);
    if (checked.status === 'paid') return checked;
    try {
      if (charge.provider === 'mercadopago') await mpCancelPayment(settings.mercadoPago.accessToken, charge.providerId);
      else await asaasDeletePayment(settings.asaas, charge.providerId);
    } catch {
      /* já expirado ou removido no provedor: segue */
    }
  }
  if (charge.status === 'pending' || charge.status === 'creating') return applyStatus(charge, 'expired');
  return charge;
}

/**
 * Pix do pedido no gateway da loja. Idempotente: com um Pix válido para o pedido, devolve o
 * mesmo; só cria outro com `renew` (o anterior expirou) ou se o total do pedido mudou.
 */
export async function ensurePixCharge(
  given: Pick<StorefrontOrder, 'id' | 'businessId'>,
  options: { renew?: boolean; document?: string; storeName?: string } = {}
): Promise<PixChargeOutcome> {
  // O valor e a situação vêm do pedido gravado, nunca de quem chamou.
  const order = await findOne<StorefrontOrder>('storefront-orders', given.id);
  if (!order || order.businessId !== given.businessId)
    return { error: 'Pedido não encontrado.', code: 'not_chargeable' };
  const settings = await gatewaySettingsFor(order.businessId);
  const provider = activePixProvider(settings);
  if (!provider) return { error: 'A loja não conectou um gateway de Pix.', code: 'not_configured' };
  if (!chargeable(order)) return { error: 'Este pedido não tem Pix a pagar.', code: 'not_chargeable' };
  const amountCents = toCents(order.total);
  const document = cleanPayerDocument(options.document);

  // Pix a substituir (expirado, valor antigo ou de outro provedor): sai do caminho antes de reservar a vaga.
  const before = latestOf(await chargesForOrder(order.businessId, order.id, 'pix'));
  if (before && before.status === 'paid') return { charge: before };
  // `renew` só troca um Pix que já expirou: um Pix válido nunca é substituído a pedido do navegador.
  if (
    before &&
    before.status === 'pending' &&
    (before.amountCents !== amountCents ||
      before.provider !== provider ||
      (options.renew && effectiveStatus(before) === 'expired'))
  ) {
    const retired = await retirePix(settings, before);
    if (retired.status === 'paid') return { charge: retired };
  }

  const now = Date.now();
  const reservation = await mutateCollection<OnlineCharge, { charge: OnlineCharge; create: boolean }>(
    CHARGES,
    (items) => {
      const mine = items
        .filter((item) => item.orderId === order.id && item.kind === 'pix')
        .sort((a, b) => a.attempt - b.attempt);
      const latest = latestOf(mine);
      const sameTerms = latest && latest.amountCents === amountCents && latest.provider === provider;
      if (latest && ['paid', 'refund_pending', 'refunded'].includes(latest.status))
        return { items, result: { charge: latest, create: false } };
      if (latest && sameTerms && latest.status === 'pending' && effectiveStatus(latest, now) === 'pending')
        return { items, result: { charge: latest, create: false } };
      if (latest && sameTerms && latest.status === 'creating' && now - Date.parse(latest.updatedAt) < CREATING_STALE_MS)
        return { items, result: { charge: latest, create: false } };
      // Tentativa que falhou (ou caiu no meio) com os mesmos termos: tenta de novo com a MESMA chave de idempotência.
      if (latest && sameTerms && (latest.status === 'failed' || latest.status === 'creating') && !latest.providerId) {
        const retry: OnlineCharge = {
          ...latest,
          status: 'creating',
          message: undefined,
          payerDocument: document || latest.payerDocument,
          updatedAt: nowIso()
        };
        return {
          items: items.map((item) => (item.id === retry.id ? retry : item)),
          result: { charge: retry, create: true }
        };
      }
      if (latest && sameTerms && effectiveStatus(latest, now) === 'expired' && !options.renew)
        return { items, result: { charge: latest, create: false } };
      const attempt = (latest?.attempt ?? 0) + 1;
      const charge: OnlineCharge = {
        id: randomUUID(),
        businessId: order.businessId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        provider,
        kind: 'pix',
        attempt,
        idempotencyKey: `${order.id}-pix-${attempt}`,
        externalReference: `${order.id}:${attempt}`,
        amountCents,
        status: 'creating',
        payerDocument: document || latest?.payerDocument,
        createdAt: nowIso(),
        updatedAt: nowIso()
      };
      return { items: [...items, charge], result: { charge, create: true } };
    }
  );
  if (!reservation) return { error: 'Não foi possível registrar a cobrança.', code: 'provider_failed' };
  if (!reservation.create) return { charge: reservation.charge };

  const reserved = reservation.charge;
  const description = `Pedido #${customerOrderNumber(order)}${options.storeName ? ` · ${options.storeName}` : ''}`;
  const expiresAt = new Date(Date.now() + PIX_TTL_MS);
  try {
    if (provider === 'mercadopago') {
      const payment = await mpCreatePix(settings.mercadoPago.accessToken, {
        amountCents,
        description,
        externalReference: reserved.externalReference,
        expiresAt,
        payerEmail: payerEmail(order),
        payerName: order.customerName,
        notificationUrl: notificationUrl(settings),
        idempotencyKey: reserved.idempotencyKey
      });
      const code = payment.point_of_interaction?.transaction_data?.qr_code;
      if (!code)
        throw new GatewayError(
          'O Mercado Pago não devolveu o código Pix. Confira se a conta tem chave Pix cadastrada.'
        );
      const saved = await updateCharge(reserved.id, {
        providerId: String(payment.id),
        code,
        expiresAt: expiresAt.toISOString(),
        status: 'pending',
        providerStatus: payment.status,
        lastCheckedAt: nowIso()
      });
      const charge = saved ?? reserved;
      await syncOrder(charge);
      return { charge };
    }
    const payer = reserved.payerDocument;
    if (!payer) {
      await updateCharge(reserved.id, { status: 'failed', message: 'CPF necessário para gerar o Pix.' });
      return { error: 'Informe o CPF para gerar o Pix.', code: 'document_required' };
    }
    // Antes de criar, procura a cobrança desta tentativa: uma resposta perdida não vira cobrança duplicada.
    const existing = await asaasFindByReference(settings.asaas, reserved.externalReference);
    const payment =
      existing ??
      (await asaasCreatePix(settings.asaas, {
        customer: await asaasCustomer(settings.asaas, {
          name: order.customerName,
          document: payer,
          phone: order.customerPhone
        }),
        amountCents,
        description,
        externalReference: reserved.externalReference
      }));
    const qr = await asaasPixQrCode(settings.asaas, payment.id);
    if (!qr.payload)
      throw new GatewayError('O Asaas não devolveu o código Pix. Confira se a conta tem chave Pix cadastrada.');
    const saved = await updateCharge(reserved.id, {
      providerId: payment.id,
      code: qr.payload,
      expiresAt: expiresAt.toISOString(),
      status: 'pending',
      providerStatus: payment.status,
      lastCheckedAt: nowIso()
    });
    const charge = saved ?? reserved;
    await syncOrder(charge);
    return { charge };
  } catch (error) {
    report(provider, 'criar Pix', error);
    const failed = await updateCharge(reserved.id, { status: 'failed', message: errorMessage(error) });
    if (failed) await syncOrder(failed);
    return { error: errorMessage(error), code: 'provider_failed' };
  }
}

/**
 * Pix que passou do prazo: cancela de verdade no provedor (no Asaas o código continuaria pagável) e marca como expirado.
 * Se o cliente pagou no último instante, a cobrança fica como paga. Devolve as que expiraram.
 */
export async function expireOverduePix(now = Date.now()) {
  const overdue = (await readCollection<OnlineCharge>(CHARGES)).filter(
    (item) => item.kind === 'pix' && item.status === 'pending' && item.expiresAt && Date.parse(item.expiresAt) <= now
  );
  const expired: OnlineCharge[] = [];
  for (const charge of overdue) {
    try {
      const result = await retirePix(await gatewaySettingsFor(charge.businessId), charge);
      if (result.status === 'expired') expired.push(result);
    } catch (error) {
      report(charge.provider, 'expirar Pix', error);
    }
  }
  return expired;
}

/** Pedido cancelado: o Pix ainda aberto é cancelado no provedor para o cliente não pagar à toa. Nunca lança. */
export async function retireOpenPix(businessId: string, orderId: string) {
  let provider: OnlinePaymentProvider = 'mercadopago';
  try {
    const latest = latestOf(await chargesForOrder(businessId, orderId, 'pix'));
    if (!latest || latest.status !== 'pending') return;
    provider = latest.provider;
    await retirePix(await gatewaySettingsFor(businessId), latest);
  } catch (error) {
    report(provider, 'cancelar Pix de pedido cancelado', error);
  }
}

/** Pix como o cliente vê no acompanhamento (sem nada interno). */
export type PublicPixCharge = {
  provider: OnlinePaymentProvider;
  status: OnlinePaymentStatus;
  code?: string;
  expiresAt?: string;
  amount: number;
  message?: string;
};

export function publicPixCharge(charge: OnlineCharge): PublicPixCharge {
  const status = effectiveStatus(charge);
  return {
    provider: charge.provider,
    status,
    amount: charge.amountCents / 100,
    code: status === 'pending' ? charge.code : undefined,
    expiresAt: charge.expiresAt,
    message: status === 'failed' ? 'Não foi possível gerar o Pix agora.' : undefined
  };
}

/** Pix do pedido para a tela do cliente, com reconsulta ao provedor (no máximo a cada 20 s). */
export async function pixChargeForOrder(order: StorefrontOrder) {
  const latest = latestOf(await chargesForOrder(order.businessId, order.id, 'pix'));
  if (!latest) return undefined;
  const fresh = latest.status === 'pending' ? await refreshCharge(latest) : latest;
  return fresh;
}

/* ---------- webhooks ---------- */

type WebhookRequest = {
  query: Record<string, unknown>;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
};
const header = (request: WebhookRequest, name: string) => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};
const asText = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);

async function chargeByProviderId(
  businessId: string,
  provider: OnlinePaymentProvider,
  providerId: string,
  kind?: OnlineCharge['kind']
) {
  return (await readCollectionBy<OnlineCharge>(CHARGES, 'businessId', businessId)).find(
    (item) => item.provider === provider && item.providerId === providerId && (!kind || item.kind === kind)
  );
}

/**
 * Aviso do Mercado Pago. Assinatura (x-signature) inválida: 401. Válida: consulta o pagamento
 * (ou a order da maquininha) pelo id e só então muda alguma coisa. Responde 500 quando o
 * provedor não respondeu, para o Mercado Pago tentar de novo.
 */
export async function handleMercadoPagoWebhook(key: string, request: WebhookRequest): Promise<number> {
  const settings = await gatewaySettingsByWebhookKey(key);
  if (!settings) return 404;
  const body = (request.body && typeof request.body === 'object' ? request.body : {}) as {
    type?: unknown;
    topic?: unknown;
    data?: { id?: unknown };
  };
  const dataId = asText(request.query['data.id']) ?? asText(body.data?.id);
  if (
    !mpValidSignature(
      settings.mercadoPago.webhookSecret,
      header(request, 'x-signature'),
      header(request, 'x-request-id'),
      dataId
    )
  )
    return 401;
  const type = asText(request.query.type) ?? asText(body.type) ?? asText(request.query.topic);
  if (!dataId || (type !== 'payment' && type !== 'order')) return 200;
  const charge =
    (await chargeByProviderId(settings.businessId, 'mercadopago', dataId, type === 'order' ? 'point' : 'pix')) ??
    (type === 'order'
      ? await chargeByProviderId(settings.businessId, 'mercadopago', dataId.toUpperCase(), 'point')
      : undefined);
  if (!charge) return 200;
  try {
    await refreshCharge(charge, { force: true });
    return 200;
  } catch (error) {
    report('mercadopago', 'webhook', error);
    return error instanceof GatewayError && (error.unreachable || error.status >= 500) ? 500 : 200;
  }
}

/** Aviso do Asaas: confere o token do webhook (asaas-access-token) e consulta a cobrança no Asaas. */
export async function handleAsaasWebhook(key: string, request: WebhookRequest): Promise<number> {
  const settings = await gatewaySettingsByWebhookKey(key);
  if (!settings) return 404;
  const expected = settings.asaas.webhookToken;
  const received = header(request, 'asaas-access-token') ?? '';
  const a = Buffer.from(received),
    b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) return 401;
  const body = (request.body && typeof request.body === 'object' ? request.body : {}) as { payment?: { id?: unknown } };
  const paymentId = asText(body.payment?.id);
  if (!paymentId) return 200;
  const charge = await chargeByProviderId(settings.businessId, 'asaas', paymentId);
  if (!charge) return 200;
  try {
    await refreshCharge(charge, { force: true });
    return 200;
  } catch (error) {
    report('asaas', 'webhook', error);
    return error instanceof GatewayError && (error.unreachable || error.status >= 500) ? 500 : 200;
  }
}

/* ---------- estorno ---------- */

export type ChargeOutcome = { charge: OnlineCharge } | { error: string; status: number };

/**
 * Estorna o pagamento online de um pedido cancelado. A cobrança passa a "estorno pedido"
 * dentro da transação antes de chamar o provedor: dois cliques não estornam duas vezes.
 */
export async function refundOrderPayment(
  businessId: string,
  orderId: string,
  kind?: OnlineCharge['kind']
): Promise<ChargeOutcome> {
  const order = await findOne<StorefrontOrder>('storefront-orders', orderId);
  if (!order || order.businessId !== businessId) return { error: 'Pedido não encontrado.', status: 404 };
  if (order.status !== 'cancelled') return { error: 'Cancele o pedido antes de estornar o pagamento.', status: 409 };
  const reserved = await mutateCollection<OnlineCharge, OnlineCharge | 'none' | 'busy'>(CHARGES, (items) => {
    const paid = items.filter(
      (item) =>
        item.orderId === orderId &&
        item.businessId === businessId &&
        (!kind || item.kind === kind) &&
        (item.status === 'paid' || item.status === 'refund_pending')
    );
    const target = paid.find((item) => item.status === 'paid');
    if (!target) return { items, result: paid.length ? 'busy' : 'none' };
    const next = { ...target, status: 'refund_pending' as const, message: undefined, updatedAt: nowIso() };
    return { items: items.map((item) => (item.id === target.id ? next : item)), result: next };
  });
  if (!reserved || reserved === 'none')
    return { error: 'Este pedido não tem pagamento online para estornar.', status: 404 };
  if (reserved === 'busy')
    return { error: 'O estorno deste pedido já foi pedido. Aguarde a confirmação do provedor.', status: 409 };

  const settings = await gatewaySettingsFor(businessId);
  const key = `${reserved.id}-refund`;
  try {
    let status: OnlinePaymentStatus = 'refund_pending';
    let providerStatus: string | undefined;
    if (reserved.provider === 'mercadopago' && reserved.kind === 'pix') {
      const refund = await mpRefundPayment(settings.mercadoPago.accessToken, reserved.providerId!, key);
      providerStatus = `refund/${refund.status}`;
      if (refund.status === 'approved') status = 'refunded';
    } else if (reserved.provider === 'mercadopago') {
      const refunded = await mpRefundOrder(settings.mercadoPago.accessToken, reserved.providerId!, key);
      providerStatus = refunded.status;
      if (refunded.status === 'refunded') status = 'refunded';
    } else {
      const payment = await asaasRefund(
        settings.asaas,
        reserved.providerId!,
        `Pedido #${reserved.orderNumber} cancelado`
      );
      providerStatus = payment.status;
      if (asaasStatus(payment) === 'refunded') status = 'refunded';
    }
    const message =
      status === 'refunded' ? 'Estorno feito.' : 'Estorno pedido ao provedor; a confirmação chega em instantes.';
    const saved =
      (await updateCharge(reserved.id, {
        status,
        providerStatus,
        message,
        ...(status === 'refunded' ? { refundedAt: nowIso() } : {})
      })) ?? reserved;
    await syncOrder(saved);
    return { charge: saved };
  } catch (error) {
    report(reserved.provider, 'estorno', error);
    const reverted = await updateCharge(reserved.id, {
      status: 'paid',
      message: `Estorno não feito: ${errorMessage(error)}`
    });
    if (reverted) await syncOrder(reverted);
    return { error: errorMessage(error), status: 502 };
  }
}

/* ---------- estorno automático do Pix ---------- */

/** Prazo para o Pix de um pedido cancelado voltar ao cliente. */
export const AUTO_REFUND_WINDOW_MS = 24 * 60 * 60_000;
/** Intervalo entre tentativas quando o provedor recusa ou está fora do ar. */
export const AUTO_REFUND_RETRY_MS = 10 * 60_000;

/**
 * Pedido cancelado: o Pix ainda aberto é cancelado no provedor e o Pix já pago volta sozinho para o cliente,
 * sem a equipe precisar tocar em "Estornar". A maquininha continua com estorno pelo botão. Nunca lança.
 */
export async function settleCancelledOrderPayment(businessId: string, orderId: string) {
  await retireOpenPix(businessId, orderId);
  try {
    const paid = (await chargesForOrder(businessId, orderId, 'pix')).some((charge) => charge.status === 'paid');
    // Falha aqui já fica registrada na cobrança; a verificação de pagamentos tenta de novo.
    if (paid) await refundOrderPayment(businessId, orderId, 'pix');
  } catch (error) {
    void reportError({
      source: 'server',
      message: `Estorno automático do Pix: ${errorMessage(error)}`,
      url: 'pagamentos'
    });
  }
}

/**
 * Reserva caso o estorno na hora falhe (provedor fora do ar, saldo insuficiente) ou o cliente pague o Pix depois
 * do cancelamento: tenta de novo a cada 10 minutos, por até 24 horas depois do cancelamento. Passado o prazo,
 * fica o aviso no pedido e o botão "Estornar" para a equipe.
 */
export async function retryCancelledPixRefunds(now = Date.now()) {
  const recent = (await readCollection<OnlineCharge>(CHARGES)).filter(
    (charge) =>
      charge.kind === 'pix' &&
      charge.status === 'paid' &&
      now - Date.parse(charge.updatedAt) >= AUTO_REFUND_RETRY_MS &&
      now - Date.parse(charge.paidAt ?? charge.updatedAt) <= 2 * AUTO_REFUND_WINDOW_MS
  );
  const refunded: OnlineCharge[] = [];
  for (const charge of recent) {
    const order = await findOne<StorefrontOrder>('storefront-orders', charge.orderId);
    if (!order || order.status !== 'cancelled') continue;
    const cancelledAt = Date.parse(order.cancelledAt ?? order.updatedAt);
    if (now - cancelledAt > AUTO_REFUND_WINDOW_MS) continue;
    const result = await refundOrderPayment(charge.businessId, charge.orderId, 'pix');
    if ('charge' in result) refunded.push(result.charge);
  }
  return refunded;
}

/* ---------- maquininha (Mercado Pago Point) ---------- */

/** Envia o valor do pedido para a maquininha da loja. Idempotente enquanto houver cobrança aguardando. */
export async function startPointCharge(
  businessId: string,
  orderId: string,
  method: 'credit_card' | 'debit_card'
): Promise<ChargeOutcome> {
  const settings = await gatewaySettingsFor(businessId);
  if (!pointReady(settings))
    return { error: 'Escolha a maquininha da loja em Configurações > Pagamentos.', status: 400 };
  const order = await findOne<StorefrontOrder>('storefront-orders', orderId);
  if (!order || order.businessId !== businessId) return { error: 'Pedido não encontrado.', status: 404 };
  if (order.status === 'cancelled') return { error: 'Pedido cancelado não pode ser cobrado.', status: 409 };
  if (order.paidAt) return { error: 'Este pedido já está pago.', status: 409 };
  if (order.totalPending || order.total <= 0)
    return { error: 'Confirme o valor do pedido antes de cobrar.', status: 400 };
  const amountCents = toCents(order.total);
  const terminalId = settings.mercadoPago.terminalId;

  const now = Date.now();
  const reservation = await mutateCollection<OnlineCharge, { charge: OnlineCharge; create: boolean }>(
    CHARGES,
    (items) => {
      const mine = items
        .filter((item) => item.orderId === orderId && item.kind === 'point')
        .sort((a, b) => a.attempt - b.attempt);
      const latest = latestOf(mine);
      if (latest && latest.status === 'paid') return { items, result: { charge: latest, create: false } };
      if (
        latest &&
        (latest.status === 'pending' ||
          (latest.status === 'creating' && now - Date.parse(latest.updatedAt) < CREATING_STALE_MS)) &&
        effectiveStatus(latest, now) !== 'expired'
      )
        return { items, result: { charge: latest, create: false } };
      const sameTerms =
        latest && latest.amountCents === amountCents && latest.method === method && latest.terminalId === terminalId;
      if (latest && sameTerms && (latest.status === 'failed' || latest.status === 'creating') && !latest.providerId) {
        const retry: OnlineCharge = { ...latest, status: 'creating', message: undefined, updatedAt: nowIso() };
        return {
          items: items.map((item) => (item.id === retry.id ? retry : item)),
          result: { charge: retry, create: true }
        };
      }
      const attempt = (latest?.attempt ?? 0) + 1;
      const charge: OnlineCharge = {
        id: randomUUID(),
        businessId,
        orderId,
        orderNumber: order.orderNumber,
        provider: 'mercadopago',
        kind: 'point',
        attempt,
        idempotencyKey: `${orderId}-point-${attempt}`,
        externalReference: `${orderId}:point:${attempt}`.slice(0, 64),
        amountCents,
        status: 'creating',
        method,
        terminalId,
        createdAt: nowIso(),
        updatedAt: nowIso()
      };
      return { items: [...items, charge], result: { charge, create: true } };
    }
  );
  if (!reservation) return { error: 'Não foi possível registrar a cobrança.', status: 500 };
  if (!reservation.create) return { charge: reservation.charge };

  try {
    const created = await mpCreatePointOrder(settings.mercadoPago.accessToken, {
      terminalId,
      amountCents,
      method,
      externalReference: reservation.charge.externalReference,
      description: `Pedido #${customerOrderNumber(order)}`,
      idempotencyKey: reservation.charge.idempotencyKey
    });
    const saved =
      (await updateCharge(reservation.charge.id, {
        providerId: created.id,
        status: mpOrderStatus(created.status),
        providerStatus: created.status,
        expiresAt: new Date(Date.now() + POINT_TTL_MS).toISOString(),
        lastCheckedAt: nowIso()
      })) ?? reservation.charge;
    await syncOrder(saved);
    return { charge: saved };
  } catch (error) {
    report('mercadopago', 'maquininha', error);
    const failed = await updateCharge(reservation.charge.id, { status: 'failed', message: errorMessage(error) });
    if (failed) await syncOrder(failed);
    return { error: errorMessage(error), status: 502 };
  }
}

/** Cobrança da maquininha de um pedido, consultando o provedor (no máximo a cada 3 s). */
export async function pointChargeStatus(businessId: string, orderId: string) {
  const latest = latestOf(await chargesForOrder(businessId, orderId, 'point'));
  if (!latest) return null;
  return latest.status === 'pending' ? refreshCharge(latest) : latest;
}

/** Cancela a cobrança que está na maquininha (desistência ou valor errado). */
export async function cancelPointCharge(businessId: string, orderId: string): Promise<ChargeOutcome> {
  const latest = latestOf(await chargesForOrder(businessId, orderId, 'point'));
  if (!latest || latest.status !== 'pending' || !latest.providerId)
    return { error: 'Não há cobrança aguardando na maquininha.', status: 404 };
  const settings = await gatewaySettingsFor(businessId);
  try {
    const { immediate, order } = await mpCancelOrder(
      settings.mercadoPago.accessToken,
      latest.providerId,
      `${latest.id}-cancel`
    );
    // Já na tela da maquininha, o cancelamento é confirmado depois (webhook ou consulta).
    if (!immediate) {
      const saved =
        (await updateCharge(latest.id, {
          providerStatus: order?.status ?? 'cancel_requested',
          message: 'Cancelamento enviado à maquininha.'
        })) ?? latest;
      await syncOrder(saved);
      return { charge: saved };
    }
    return {
      charge: await applyStatus(latest, 'cancelled', { providerStatus: order?.status, message: 'Cobrança cancelada.' })
    };
  } catch (error) {
    // A maquininha pode ter aprovado nesse meio tempo: confere antes de dizer que falhou.
    const checked = await refreshCharge(latest, { force: true }).catch(() => latest);
    if (checked.status !== 'pending') return { charge: checked };
    report('mercadopago', 'cancelar na maquininha', error);
    return { error: errorMessage(error), status: 502 };
  }
}
