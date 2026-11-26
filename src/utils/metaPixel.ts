/**
 * Pixel da Meta no cardápio digital.
 *
 * Cada evento sai duas vezes com o mesmo `eventID`: pelo Pixel (navegador) e pelo servidor
 * (Conversions API, em /meta-event). A Meta junta os dois e conta um só.
 *
 * Pedido feito = AddPaymentInfo (id `pagamento-<pedido>`). A compra (Purchase, id `pedido-<pedido>`)
 * só conta quando o pedido vale: pagamento online confirmado ou, sem pagamento antes, pedido
 * concluído. O servidor manda os dois sozinho; o navegador marca o AddPaymentInfo no fechamento e
 * a compra na página de acompanhamento, se o cliente estiver com ela aberta.
 *
 * O carregamento é feito aqui (e não com o <script> que a Meta sugere colar na página)
 * porque a CSP do sistema não aceita script embutido.
 */

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

export type MetaCustomData = {
  value?: number;
  currency?: 'BRL';
  content_ids?: string[];
  content_type?: 'product';
  content_name?: string;
  num_items?: number;
};

let activePixel = '';
let activeSlug = '';

const newEventId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** O mesmo "carregador" que a Meta publica, escrito como código normal. */
function installFbq() {
  if (window.fbq) return window.fbq;
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  } as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];
  window.fbq = fbq;
  window._fbq ??= fbq;
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(script);
  return fbq;
}

function cookie(name: string) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** Cookies do Pixel e a página atual, para o servidor mandar junto (melhora o reconhecimento). */
export function metaContext() {
  if (!activePixel) return undefined;
  let fbc = cookie('_fbc');
  // Chegou por um anúncio e o Pixel ainda não gravou o cookie: monta no mesmo formato.
  const fbclid = new URLSearchParams(window.location.search).get('fbclid');
  if (!fbc && fbclid) fbc = `fb.1.${Date.now()}.${fbclid}`;
  return { fbp: cookie('_fbp'), fbc, eventSourceUrl: window.location.href };
}

function relay(eventName: string, eventId: string, customData?: MetaCustomData) {
  if (!activeSlug) return;
  void fetch(`/api/storefront/public/${encodeURIComponent(activeSlug)}/meta-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventName, eventId, customData, ...metaContext() }),
    keepalive: true
  }).catch(() => undefined);
}

/** Liga o Pixel da loja (uma vez por página) e marca a visita. Sem ID, não faz nada. */
export function initMetaPixel(slug: string, pixelId?: string) {
  if (!pixelId || !/^\d{8,20}$/.test(pixelId) || typeof window === 'undefined') return;
  if (activePixel === pixelId) return;
  const fbq = installFbq();
  fbq('init', pixelId);
  activePixel = pixelId;
  activeSlug = slug;
  trackMetaEvent('PageView');
}

/** Evento padrão no Pixel e, com o mesmo id, pelo servidor. */
export function trackMetaEvent(
  eventName: 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout',
  customData?: MetaCustomData
) {
  if (!activePixel || !window.fbq) return;
  const eventId = newEventId();
  if (eventName === 'PageView') window.fbq('track', 'PageView', {}, { eventID: eventId });
  else window.fbq('track', eventName, customData ?? {}, { eventID: eventId });
  relay(eventName, eventId, customData);
}

type TrackedOrder = {
  id: string;
  total: number;
  items: { productId: string; quantity: number }[];
};

const orderData = (order: TrackedOrder) => ({
  value: Math.round(order.total * 100) / 100,
  currency: 'BRL',
  content_type: 'product',
  content_ids: [...new Set(order.items.map((item) => item.productId))],
  num_items: order.items.reduce((sum, item) => sum + item.quantity, 0)
});

/** Pedido feito (pagamento escolhido). O servidor envia o mesmo evento pela Conversions API. */
export function trackMetaPaymentInfo(order: TrackedOrder) {
  if (!activePixel || !window.fbq) return;
  window.fbq('track', 'AddPaymentInfo', orderData(order), { eventID: `pagamento-${order.id}` });
}

/** A Meta só junta Pixel e servidor dentro de 48 h: depois disso o navegador não marca mais. */
const PURCHASE_WINDOW_MS = 48 * 3_600_000;
const purchaseKey = (orderId: string) => `maispedido:meta-compra:${orderId}`;

/**
 * Compra no Pixel, na página de acompanhamento, quando o pedido foi pago ou concluído.
 * Uma vez por pedido neste navegador; o servidor envia a mesma compra pela Conversions API.
 */
export function trackMetaPurchase(order: TrackedOrder & { status: string; paidAt?: string; updatedAt: string }) {
  if (!activePixel || !window.fbq) return;
  if (order.status === 'cancelled' || (order.status !== 'finished' && !order.paidAt)) return;
  const at = Date.parse(order.status === 'finished' ? order.updatedAt : (order.paidAt ?? order.updatedAt));
  if (!Number.isFinite(at) || Date.now() - at > PURCHASE_WINDOW_MS) return;
  try {
    if (window.localStorage.getItem(purchaseKey(order.id))) return;
    window.localStorage.setItem(purchaseKey(order.id), String(Date.now()));
  } catch {
    /* sem armazenamento: a Meta junta pelo event_id do mesmo jeito */
  }
  window.fbq('track', 'Purchase', orderData(order), { eventID: `pedido-${order.id}` });
}
