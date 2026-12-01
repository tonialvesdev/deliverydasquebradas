import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { businessFeatures } from './access';
import type { MetaIntegrationStatus, MetaLead, StorefrontOrder } from '../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { decryptSecret as decryptStoreSecret, encryptSecret as encryptStoreSecret } from './payments/secrets';
import { onOrderChange, onOrderPaid } from './orderHooks';
import {
  DEFAULT_GRAPH_VERSION,
  paymentInfoEvent,
  purchaseEvent,
  sendMetaEvents,
  type BrowserContext,
  type MetaServerEvent
} from './metaConversions';

type MetaServerConfig = {
  appSecret: string;
  graphVersion: string;
  verifyToken: string;
  encryptionKey: string;
  publicBaseUrl: string;
};

type MetaConnection = {
  id: string;
  businessId: string;
  pixelId: string;
  pixelName: string;
  pageId: string;
  pageName: string;
  /** Token da Conversions API (criptografado com a chave do servidor; não depende do .env). */
  capiToken?: string;
  /** Código de teste do Gerenciador de Eventos: com ele, os eventos aparecem em "Testar eventos". */
  testEventCode?: string;
  /** Token usado nos Lead Ads (conexões antigas também enviavam as conversões com ele). */
  encryptedAccessToken?: string;
  encryptedPageAccessToken?: string;
  leadWebhookActive: boolean;
  eventsSent?: number;
  lastEventAt?: string;
  lastEventName?: string;
  lastEventError?: string;
  lastEventErrorAt?: string;
  createdAt: string;
  updatedAt: string;
};

type GraphError = { error?: { message?: string } };
type GraphAsset = { id?: string; name?: string; access_token?: string };
type GraphLead = {
  id?: string;
  created_time?: string;
  ad_id?: string;
  form_id?: string;
  field_data?: { name?: string; values?: unknown[] }[];
};

const env = (name: string) => process.env[name]?.trim() || '';

export function getMetaServerConfig(): MetaServerConfig {
  return {
    appSecret: env('META_APP_SECRET'),
    graphVersion: env('META_GRAPH_VERSION') || env('WHATSAPP_GRAPH_VERSION'),
    verifyToken: env('META_LEADS_VERIFY_TOKEN'),
    encryptionKey: env('META_TOKEN_ENCRYPTION_KEY') || env('WHATSAPP_TOKEN_ENCRYPTION_KEY'),
    publicBaseUrl: env('META_PUBLIC_BASE_URL').replace(/\/$/, '')
  };
}

/** O que falta no servidor para os Lead Ads (o Pixel e a Conversions API funcionam sem nada disso). */
export function getMetaServerMissing() {
  const config = getMetaServerConfig();
  const required: [keyof MetaServerConfig, string][] = [
    ['appSecret', 'META_APP_SECRET'],
    ['graphVersion', 'META_GRAPH_VERSION'],
    ['verifyToken', 'META_LEADS_VERIFY_TOKEN'],
    ['encryptionKey', 'META_TOKEN_ENCRYPTION_KEY'],
    ['publicBaseUrl', 'META_PUBLIC_BASE_URL']
  ];
  return required.filter(([key]) => !config[key]).map(([, name]) => name);
}

export const normalizeMetaId = (value: unknown) => (typeof value === 'string' ? value.replace(/\D/g, '') : '');

/** Código de teste do Gerenciador de Eventos (ex.: TEST12345). Vazio apaga. */
export const normalizeTestEventCode = (value: unknown) =>
  typeof value === 'string'
    ? value
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 40)
    : '';

const encryptionKey = () => createHash('sha256').update(getMetaServerConfig().encryptionKey).digest();

function encryptSecret(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
}

function decryptSecret(value: string) {
  const [iv, tag, encrypted] = value.split('.');
  if (!iv || !tag || !encrypted) throw new Error('A credencial Meta armazenada está inválida. Reconecte a integração.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
}

const graphVersion = () => getMetaServerConfig().graphVersion || DEFAULT_GRAPH_VERSION;

async function graph<T>(path: string, accessToken: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`https://graph.facebook.com/${graphVersion()}/${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...options?.headers }
  });
  const body = (await response.json().catch(() => ({}))) as T & GraphError;
  if (!response.ok) throw new Error(body.error?.message || `A Meta respondeu com status ${response.status}.`);
  return body;
}

async function connectionForBusiness(businessId: string) {
  return (await readCollectionBy<MetaConnection>('meta-connections', 'businessId', businessId))[0] || null;
}

export async function findMetaConnectionByPageId(pageId: string) {
  return (await readCollection<MetaConnection>('meta-connections')).find((item) => item.pageId === pageId) || null;
}

/** Token que envia as conversões: o da Conversions API ou, em conexões antigas, o dos Lead Ads. */
function conversionsToken(connection: MetaConnection) {
  const token = decryptStoreSecret(connection.capiToken);
  if (token) return token;
  if (!connection.encryptedAccessToken || !getMetaServerConfig().encryptionKey) return '';
  try {
    return decryptSecret(connection.encryptedAccessToken);
  } catch {
    return '';
  }
}

export async function getMetaIntegrationStatus(businessId: string): Promise<MetaIntegrationStatus> {
  const missing = getMetaServerMissing();
  const connection = await connectionForBusiness(businessId);
  const leads = await readCollectionBy<MetaLead>('meta-leads', 'businessId', businessId);
  const lastLeadAt = leads.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0]?.receivedAt;
  const token = connection ? conversionsToken(connection) : '';
  // O erro só aparece se for mais novo que o último envio que deu certo.
  const lastEventError =
    connection?.lastEventError && (connection.lastEventErrorAt ?? '') > (connection.lastEventAt ?? '')
      ? connection.lastEventError
      : undefined;
  return {
    configured: Boolean(connection?.pixelId),
    serverReady: missing.length === 0,
    missing,
    leadWebhookActive: Boolean(connection?.leadWebhookActive),
    capiReady: Boolean(token),
    capiTokenHint: token ? `••••${token.slice(-4)}` : undefined,
    testEventCode: connection?.testEventCode || undefined,
    eventsSent: connection?.eventsSent ?? 0,
    lastEventAt: connection?.lastEventAt,
    lastEventName: connection?.lastEventName,
    lastEventError,
    lastEventErrorAt: lastEventError ? connection?.lastEventErrorAt : undefined,
    leadsReceived: leads.length,
    lastLeadAt,
    webhookPath: '/api/meta/webhook',
    webhookUrl: getMetaServerConfig().publicBaseUrl
      ? `${getMetaServerConfig().publicBaseUrl}/api/meta/webhook`
      : undefined,
    ...(connection
      ? {
          pixelId: connection.pixelId,
          pixelName: connection.pixelName,
          pageId: connection.pageId || undefined,
          pageName: connection.pageName || undefined
        }
      : {})
  };
}

/** Pixel liberado no plano da loja (CRM, CRM AI ou o adicional do Essencial). */
const pixelAllowed = async (businessId: string) => (await businessFeatures(businessId)).includes('pixel');

/** Pixel da loja para o cardápio digital (só o ID, que já é público por natureza). */
export async function publicPixelId(businessId: string) {
  if (!(await pixelAllowed(businessId))) return undefined;
  return (await connectionForBusiness(businessId))?.pixelId || undefined;
}

/**
 * Salva o Pixel da loja. Só o ID já liga o Pixel no cardápio digital; o token liga o envio
 * pelo servidor (Conversions API); a Página liga os Lead Ads (exige o app Meta no servidor).
 * Sem token novo, o que já estava salvo continua valendo: o token nunca volta ao navegador.
 */
export async function connectMetaIntegration(input: {
  businessId: string;
  pixelId: string;
  pageId?: string;
  accessToken?: string;
  testEventCode?: string;
}) {
  const pixelId = normalizeMetaId(input.pixelId);
  const pageId = normalizeMetaId(input.pageId || '');
  const accessToken = (input.accessToken || '').trim();
  if (pixelId.length < 8) throw new Error('Informe um ID de Pixel ou Dataset válido (só números).');
  if (accessToken && accessToken.length < 20) throw new Error('O token de acesso da Meta parece incompleto.');

  const previous = await connectionForBusiness(input.businessId);
  const samePixel = previous?.pixelId === pixelId;
  let pixelName = samePixel ? previous?.pixelName || '' : '';
  if (accessToken) {
    const pixel = await graph<GraphAsset>(`${pixelId}?fields=id,name`, accessToken);
    if (normalizeMetaId(pixel.id) !== pixelId) throw new Error('O token não tem acesso a este Pixel/Dataset.');
    pixelName = pixel.name || pixelName;
  }

  const samePage = Boolean(pageId) && previous?.pageId === pageId;
  let pageName = samePage ? previous?.pageName || '' : '';
  let encryptedAccessToken = previous?.encryptedAccessToken;
  let encryptedPageAccessToken = samePage ? previous?.encryptedPageAccessToken : undefined;
  let leadWebhookActive = Boolean(samePage && previous?.leadWebhookActive);
  // Página nova (ou token novo): assina o webhook dos Lead Ads de novo.
  if (pageId && (!leadWebhookActive || accessToken)) {
    if (getMetaServerMissing().length) throw new Error('Os Lead Ads ainda não foram habilitados no servidor.');
    if (!accessToken) throw new Error('Informe o token de acesso para conectar a Página dos Lead Ads.');
    const page = await graph<GraphAsset>(`${pageId}?fields=id,name,access_token`, accessToken);
    if (normalizeMetaId(page.id) !== pageId) throw new Error('A Página autorizada não corresponde ao ID informado.');
    pageName = page.name || '';
    const pageAccessToken = page.access_token || accessToken;
    await graph(`${pageId}/subscribed_apps?subscribed_fields=leadgen`, pageAccessToken, { method: 'POST', body: '{}' });
    encryptedAccessToken = encryptSecret(accessToken);
    encryptedPageAccessToken = encryptSecret(pageAccessToken);
    leadWebhookActive = true;
  }

  const now = new Date().toISOString();
  const connection: MetaConnection = {
    ...(samePixel && previous ? previous : {}),
    id: input.businessId,
    businessId: input.businessId,
    pixelId,
    pixelName: pixelName || `Pixel ${pixelId}`,
    pageId,
    pageName,
    capiToken: accessToken ? encryptStoreSecret(accessToken) : samePixel ? previous?.capiToken : undefined,
    testEventCode: normalizeTestEventCode(input.testEventCode) || undefined,
    encryptedAccessToken: samePixel || accessToken ? encryptedAccessToken : undefined,
    encryptedPageAccessToken,
    leadWebhookActive,
    createdAt: previous?.createdAt || now,
    updatedAt: now
  };
  await mutateCollection<MetaConnection, true>('meta-connections', (items) => ({
    items: [...items.filter((item) => item.businessId !== input.businessId), connection],
    result: true
  }));
  return getMetaIntegrationStatus(input.businessId);
}

/** Tira só o token da Conversions API: o Pixel continua no cardápio. */
export async function removeMetaConversionsToken(businessId: string) {
  await mutateCollection<MetaConnection, true>('meta-connections', (items) => {
    const index = items.findIndex((item) => item.businessId === businessId);
    if (index < 0) return null;
    const next = [...items];
    next[index] = {
      ...items[index],
      capiToken: undefined,
      // Conexões antigas enviavam com o token dos Lead Ads: sem ele também, nada sai pelo servidor.
      encryptedAccessToken: items[index].leadWebhookActive ? items[index].encryptedAccessToken : undefined,
      updatedAt: new Date().toISOString()
    };
    return { items: next, result: true };
  });
  return getMetaIntegrationStatus(businessId);
}

export async function disconnectMetaIntegration(businessId: string) {
  const connection = await connectionForBusiness(businessId);
  if (connection?.pageId && connection.encryptedPageAccessToken) {
    try {
      await graph(`${connection.pageId}/subscribed_apps`, decryptSecret(connection.encryptedPageAccessToken), {
        method: 'DELETE'
      });
    } catch {
      // A remoção local não deve ficar bloqueada por token expirado na Meta.
    }
  }
  await mutateCollection<MetaConnection, true>('meta-connections', (items) => ({
    items: items.filter((item) => item.businessId !== businessId),
    result: true
  }));
  return getMetaIntegrationStatus(businessId);
}

export function verifyMetaSignature(body: Buffer, signature: string) {
  const secret = getMetaServerConfig().appSecret;
  if (!secret || !signature) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export function mapMetaLeadFields(fieldData: GraphLead['field_data']) {
  return Object.fromEntries(
    (fieldData || []).flatMap((field) => {
      const name = String(field.name || '').trim();
      if (!name) return [];
      return [[name, (field.values || []).map((value) => String(value)).join(', ')]];
    })
  );
}

export async function importMetaLead(pageId: string, providerId: string) {
  const connection = await findMetaConnectionByPageId(pageId);
  if (!connection?.encryptedPageAccessToken) return null;
  const pageToken = decryptSecret(connection.encryptedPageAccessToken);
  const lead = await graph<GraphLead>(`${providerId}?fields=id,created_time,ad_id,form_id,field_data`, pageToken);
  if (!lead.id) throw new Error('A Meta não devolveu o identificador do lead.');

  const receivedAt = new Date().toISOString();
  const item: MetaLead = {
    id: `${connection.businessId}:${lead.id}`,
    businessId: connection.businessId,
    providerId: lead.id,
    pageId,
    formId: lead.form_id,
    adId: lead.ad_id,
    fields: mapMetaLeadFields(lead.field_data),
    status: 'new',
    createdAt: lead.created_time || receivedAt,
    receivedAt
  };
  await mutateCollection<MetaLead, true>('meta-leads', (items) => ({
    items: [...items.filter((existing) => existing.id !== item.id), item],
    result: true
  }));
  return item;
}

/** Guarda o resultado do último envio para o painel mostrar. */
async function recordSend(
  businessId: string,
  eventName: string,
  result: { ok: boolean; error?: string; count: number }
) {
  const now = new Date().toISOString();
  await mutateCollection<MetaConnection, true>('meta-connections', (items) => {
    const index = items.findIndex((item) => item.businessId === businessId);
    if (index < 0) return null;
    const next = [...items];
    next[index] = result.ok
      ? {
          ...items[index],
          eventsSent: (items[index].eventsSent ?? 0) + result.count,
          lastEventAt: now,
          lastEventName: eventName
        }
      : { ...items[index], lastEventError: result.error?.slice(0, 300), lastEventErrorAt: now };
    return { items: next, result: true };
  });
}

export type DispatchResult = { sent: true; eventsReceived: number } | { sent: false; reason: string };

/**
 * Envia eventos da loja pela Conversions API. Sem Pixel ou sem token, não faz nada.
 * Nunca lança: uma falha da Meta não pode atrapalhar um pedido.
 */
export async function dispatchMetaEvents(businessId: string, events: MetaServerEvent[]): Promise<DispatchResult> {
  const connection = await connectionForBusiness(businessId).catch(() => null);
  if (!connection?.pixelId || !events.length) return { sent: false, reason: 'Pixel não configurado.' };
  if (!(await pixelAllowed(businessId).catch(() => false)))
    return { sent: false, reason: 'O Pixel da Meta não está incluído no plano da loja.' };
  const accessToken = conversionsToken(connection);
  if (!accessToken) return { sent: false, reason: 'Sem token da Conversions API.' };
  const result = await sendMetaEvents({
    pixelId: connection.pixelId,
    accessToken,
    graphVersion: graphVersion(),
    testEventCode: connection.testEventCode,
    events
  });
  await recordSend(businessId, events[events.length - 1].event_name, {
    ok: result.ok,
    error: result.ok ? undefined : result.error,
    count: result.ok ? result.eventsReceived || events.length : 0
  }).catch(() => undefined);
  if (!result.ok) {
    console.warn('[deliverydq] Conversions API:', result.error);
    return { sent: false, reason: result.error };
  }
  return { sent: true, eventsReceived: result.eventsReceived };
}

/**
 * Pedido do cardápio esperando virar compra para a Meta. Guarda os dados do navegador de quem
 * pediu (IP, cookies do Pixel) até o pagamento confirmar ou o pedido ser concluído; sai daqui ao
 * enviar a compra ou ao cancelar, e some sozinho depois de 30 dias.
 */
type PendingPurchase = { id: string; businessId: string; browser: BrowserContext; createdAt: string };
const PENDING_COLLECTION = 'meta-pending-purchases';
const PENDING_MAX_AGE_MS = 30 * 86_400_000;

/**
 * Pedido feito no cardápio digital: envia o AddPaymentInfo agora e deixa a compra (Purchase)
 * guardada para quando o pedido valer (ver `sendMetaPurchaseOnce`).
 */
export async function startMetaOrderTracking(order: StorefrontOrder, browser: BrowserContext) {
  try {
    const connection = await connectionForBusiness(order.businessId);
    if (!connection?.pixelId || !(await pixelAllowed(order.businessId))) return;
    const now = Date.now();
    await mutateCollection<PendingPurchase, true>(PENDING_COLLECTION, (items) => ({
      items: [
        ...items.filter((item) => item.id !== order.id && now - Date.parse(item.createdAt) < PENDING_MAX_AGE_MS),
        { id: order.id, businessId: order.businessId, browser, createdAt: new Date(now).toISOString() }
      ],
      result: true
    }));
    await dispatchMetaEvents(order.businessId, [paymentInfoEvent(order, browser)]);
  } catch (error) {
    console.warn('[deliverydq] Conversions API (pedido novo):', (error as Error)?.message);
  }
}

/**
 * Compra para a Meta, uma vez só por pedido: no pagamento online confirmado ou, se não foi pago
 * antes, quando o pedido é concluído (entregue ou retirado). Mesmo event_id do Pixel no acompanhamento.
 */
export async function sendMetaPurchaseOnce(order: StorefrontOrder) {
  try {
    const pending = await mutateCollection<PendingPurchase, PendingPurchase>(PENDING_COLLECTION, (items) => {
      const found = items.find((item) => item.id === order.id);
      return found ? { items: items.filter((item) => item.id !== order.id), result: found } : null;
    });
    if (!pending || order.status === 'cancelled') return;
    await dispatchMetaEvents(order.businessId, [purchaseEvent(order, pending.browser)]);
  } catch (error) {
    console.warn('[deliverydq] Conversions API (compra):', (error as Error)?.message);
  }
}

/** Pedido cancelado: a compra não vai mais acontecer, e os dados do navegador saem. */
async function dropMetaPendingPurchase(orderId: string) {
  await mutateCollection<PendingPurchase, true>(PENDING_COLLECTION, (items) =>
    items.some((item) => item.id === orderId)
      ? { items: items.filter((item) => item.id !== orderId), result: true }
      : null
  ).catch(() => undefined);
}

onOrderPaid((order) => sendMetaPurchaseOnce(order));
onOrderChange(({ order, previousStatus }) => {
  if (order.status === 'finished' && previousStatus !== 'finished') return sendMetaPurchaseOnce(order);
  if (order.status === 'cancelled') return dropMetaPendingPurchase(order.id);
});

/** Evento de teste do painel: aparece em "Testar eventos" da Meta quando há código de teste. */
export async function sendMetaTestEvent(businessId: string, browser: BrowserContext) {
  const connection = await connectionForBusiness(businessId);
  if (!connection?.pixelId) throw new Error('Salve o ID do Pixel primeiro.');
  if (!conversionsToken(connection)) throw new Error('Informe o token da Conversions API para enviar pelo servidor.');
  const result = await dispatchMetaEvents(businessId, [
    {
      event_name: 'PageView',
      event_time: Math.floor(Date.now() / 1000),
      event_id: `teste-${Date.now()}`,
      action_source: 'website',
      event_source_url: browser.eventSourceUrl,
      user_data: {
        ...(browser.ip ? { client_ip_address: browser.ip } : {}),
        ...(browser.userAgent ? { client_user_agent: browser.userAgent.slice(0, 500) } : {})
      }
    }
  ]);
  if (!result.sent) throw new Error(result.reason);
  return { eventsReceived: result.eventsReceived, testEventCode: connection.testEventCode };
}

export async function sendMetaCrmEvent(
  businessId: string,
  input: { eventName: string; leadId: string; value?: number; currency?: string }
) {
  const connection = await connectionForBusiness(businessId);
  if (!connection) throw new Error('Conecte a integração Meta antes de enviar conversões.');
  const accessToken = conversionsToken(connection);
  if (!accessToken) throw new Error('Informe o token da Conversions API antes de enviar conversões.');
  const event = {
    event_name: input.eventName,
    event_time: Math.floor(Date.now() / 1000),
    action_source: 'system_generated',
    event_source: 'crm',
    user_data: { lead_id: input.leadId },
    ...(input.value === undefined ? {} : { custom_data: { value: input.value, currency: input.currency || 'BRL' } })
  };
  return graph<{ events_received?: number }>(`${connection.pixelId}/events`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      data: [event],
      ...(connection.testEventCode ? { test_event_code: connection.testEventCode } : {})
    })
  });
}
