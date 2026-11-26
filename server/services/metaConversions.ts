import { createHash } from 'node:crypto';
import type { StorefrontOrder } from '../../src/types';

/**
 * Conversions API da Meta (envio de eventos pelo servidor).
 *
 * O Pixel no navegador e o servidor mandam o mesmo evento com o mesmo `event_id`: a Meta
 * junta os dois (deduplicação) e fica com o que chegou. O servidor alcança quem bloqueia o
 * Pixel e manda os dados do cliente (telefone, nome, cidade) sempre com hash SHA-256,
 * como a Meta exige. Nada aqui lança erro para quem chama sem passar pelo `sendMetaEvents`.
 */

/** Eventos que o cardápio digital pode repassar ao servidor (o Purchase sai da criação do pedido). */
export const RELAYED_EVENTS = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout'] as const;
export type RelayedEvent = (typeof RELAYED_EVENTS)[number];
export const isRelayedEvent = (value: unknown): value is RelayedEvent =>
  typeof value === 'string' && (RELAYED_EVENTS as readonly string[]).includes(value);

/** Versão da Graph API quando o servidor não define META_GRAPH_VERSION. */
export const DEFAULT_GRAPH_VERSION = 'v23.0';

/** Dados do navegador que ajudam a Meta a reconhecer a pessoa (nenhum é obrigatório). */
export type BrowserContext = {
  ip?: string;
  userAgent?: string;
  /** Cookie _fbp do Pixel. */
  fbp?: string;
  /** Cookie _fbc (clique em anúncio, vem do fbclid). */
  fbc?: string;
  /** Página em que o evento aconteceu. */
  eventSourceUrl?: string;
};

export type MetaEventCustomData = {
  value?: number;
  currency?: string;
  content_ids?: string[];
  content_type?: 'product';
  contents?: { id: string; quantity: number; item_price?: number }[];
  num_items?: number;
  order_id?: string;
};

export type MetaServerEvent = {
  event_name: string;
  event_time: number;
  event_id?: string;
  action_source: 'website' | 'system_generated';
  event_source_url?: string;
  user_data: Record<string, string | string[]>;
  custom_data?: MetaEventCustomData;
};

export const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

const stripAccents = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Telefone no formato da Meta: só dígitos, com o 55 do Brasil. */
export function normalizePhoneForMeta(phone: string) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
}

/** Nome, cidade: minúsculas, sem acento nem pontuação (a Meta compara o hash exato). */
const normalizeText = (value: string) =>
  stripAccents(value.trim().toLowerCase())
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Primeiro e último nome, como a Meta separa (fn e ln). */
export function splitName(fullName: string) {
  const parts = normalizeText(fullName).split(' ').filter(Boolean);
  return { first: parts[0] ?? '', last: parts.length > 1 ? parts[parts.length - 1] : '' };
}

/** _fbp / _fbc têm formato fixo (fb.1.<tempo>.<valor>); qualquer outra coisa é descartada. */
const cookieValue = (value?: string) =>
  value && /^fb\.\d\.\d{10,}\.[\w.-]{1,500}$/.test(value.trim()) ? value.trim() : undefined;

/** user_data da Conversions API: dados pessoais com hash, dados técnicos do navegador sem hash. */
export function buildUserData(
  customer: { name?: string; phone?: string; city?: string; state?: string; cep?: string } | undefined,
  browser: BrowserContext
) {
  const data: Record<string, string | string[]> = {};
  const phone = normalizePhoneForMeta(customer?.phone ?? '');
  if (phone) {
    data.ph = [sha256(phone)];
    // Mesmo cliente, mesmo identificador em todos os pedidos (a Meta liga as compras dele).
    data.external_id = [sha256(phone)];
  }
  if (customer?.name) {
    const { first, last } = splitName(customer.name);
    if (first) data.fn = [sha256(first)];
    if (last) data.ln = [sha256(last)];
  }
  const city = normalizeText(customer?.city ?? '').replace(/ /g, '');
  if (city) data.ct = [sha256(city)];
  const state = normalizeText(customer?.state ?? '').replace(/ /g, '');
  if (state.length === 2) data.st = [sha256(state)];
  const cep = (customer?.cep ?? '').replace(/\D/g, '');
  if (cep.length === 8) data.zp = [sha256(cep)];
  if (phone || customer?.name || city) data.country = [sha256('br')];
  if (browser.ip) data.client_ip_address = browser.ip;
  if (browser.userAgent) data.client_user_agent = browser.userAgent.slice(0, 500);
  const fbp = cookieValue(browser.fbp);
  const fbc = cookieValue(browser.fbc);
  if (fbp) data.fbp = fbp;
  if (fbc) data.fbc = fbc;
  return data;
}

/** Endereço da página só se for http(s), sem o que vem depois do # e limitado em tamanho. */
export function safeSourceUrl(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    url.hash = '';
    return url.toString().slice(0, 1000);
  } catch {
    return undefined;
  }
}

/** Identificador do Purchase de um pedido: o cardápio usa o mesmo no Pixel (deduplicação). */
export const purchaseEventId = (orderId: string) => `pedido-${orderId}`;
/** Identificador do AddPaymentInfo (pedido feito, pagamento escolhido, ainda sem pagar ou entregar). */
export const paymentInfoEventId = (orderId: string) => `pagamento-${orderId}`;

/**
 * Compra de um pedido do cardápio digital. Só sai quando o pedido vale de verdade:
 * pagamento online confirmado ou, se não foi pago antes, entrega/retirada concluída.
 */
export function purchaseEvent(order: StorefrontOrder, browser: BrowserContext, now = Date.now()): MetaServerEvent {
  return orderEvent('Purchase', purchaseEventId(order.id), order, browser, now);
}

/** Pedido feito no cardápio: o cliente escolheu como pagar (a compra só conta depois). */
export function paymentInfoEvent(order: StorefrontOrder, browser: BrowserContext, now = Date.now()): MetaServerEvent {
  return orderEvent('AddPaymentInfo', paymentInfoEventId(order.id), order, browser, now);
}

function orderEvent(
  eventName: 'Purchase' | 'AddPaymentInfo',
  eventId: string,
  order: StorefrontOrder,
  browser: BrowserContext,
  now: number
): MetaServerEvent {
  const contents = order.items.map((item) => ({
    id: item.productId,
    quantity: item.quantity,
    item_price: Math.round((item.unitPrice ?? 0) * 100) / 100
  }));
  return {
    event_name: eventName,
    event_time: Math.floor(now / 1000),
    event_id: eventId,
    action_source: 'website',
    event_source_url: safeSourceUrl(browser.eventSourceUrl),
    user_data: buildUserData(
      {
        name: order.customerName,
        phone: order.customerPhone,
        city: order.address?.city,
        state: order.address?.state,
        cep: order.address?.cep
      },
      browser
    ),
    custom_data: {
      value: Math.round(order.total * 100) / 100,
      currency: 'BRL',
      content_type: 'product',
      content_ids: [...new Set(order.items.map((item) => item.productId))],
      contents,
      num_items: order.items.reduce((sum, item) => sum + item.quantity, 0),
      order_id: String(order.orderNumber)
    }
  };
}

/** custom_data vindo do navegador: só os campos conhecidos, com tipos conferidos. */
export function sanitizeCustomData(raw: unknown): MetaEventCustomData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const input = raw as Record<string, unknown>;
  const data: MetaEventCustomData = {};
  const value = Number(input.value);
  if (input.value !== undefined && Number.isFinite(value) && value >= 0 && value < 1_000_000) {
    data.value = Math.round(value * 100) / 100;
    data.currency = 'BRL';
  }
  if (Array.isArray(input.content_ids)) {
    const ids = input.content_ids
      .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 100)
      .slice(0, 50);
    if (ids.length) {
      data.content_ids = ids;
      data.content_type = 'product';
    }
  }
  const items = Number(input.num_items);
  if (Number.isInteger(items) && items > 0 && items <= 1000) data.num_items = items;
  return Object.keys(data).length ? data : undefined;
}

/** event_id do navegador: curto e só com caracteres seguros. */
export const safeEventId = (value: unknown) =>
  typeof value === 'string' && /^[\w:.-]{8,100}$/.test(value) ? value : undefined;

export type SendResult = { ok: true; eventsReceived: number; traceId?: string } | { ok: false; error: string };

/** Envia eventos ao Dataset/Pixel. Não lança: devolve o erro da Meta para o painel mostrar. */
export async function sendMetaEvents(input: {
  pixelId: string;
  accessToken: string;
  graphVersion?: string;
  testEventCode?: string;
  events: MetaServerEvent[];
  fetcher?: typeof fetch;
}): Promise<SendResult> {
  const version = input.graphVersion || DEFAULT_GRAPH_VERSION;
  const body: Record<string, unknown> = { data: input.events };
  if (input.testEventCode) body.test_event_code = input.testEventCode;
  try {
    const response = await (input.fetcher ?? fetch)(`https://graph.facebook.com/${version}/${input.pixelId}/events`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000)
    });
    const result = (await response.json().catch(() => ({}))) as {
      events_received?: number;
      fbtrace_id?: string;
      error?: { message?: string };
    };
    if (!response.ok)
      return { ok: false, error: result.error?.message || `A Meta respondeu com status ${response.status}.` };
    return { ok: true, eventsReceived: result.events_received ?? 0, traceId: result.fbtrace_id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Falha de conexão com a Meta.' };
  }
}
