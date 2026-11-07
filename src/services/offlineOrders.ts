import { api, ApiError, type StaffOrderPayload } from './api/client';
import type { StorefrontOrder } from '../types';

/**
 * Pedidos do PDV lançados sem conexão com o servidor.
 *
 * O pedido fica guardado neste computador com um número provisório, entra no quadro
 * (marcado como "aguardando envio") e sobe sozinho quando a conexão volta. Cada um leva
 * um `externalId` próprio: se o envio cair no meio e for repetido, o servidor reconhece
 * e não registra duas vezes.
 */

export type QueuedOrder = {
  externalId: string;
  payload: StaffOrderPayload;
  provisional: StorefrontOrder;
  queuedAt: string;
};
export type FlushResult = {
  sent: { provisional: StorefrontOrder; saved: StorefrontOrder }[];
  rejected: { provisional: StorefrontOrder; message: string }[];
  remaining: number;
};

export const OFFLINE_ORDERS_EVENT = 'maispedido:offline-orders';
export const OFFLINE_ID_PREFIX = 'offline:';

const queueKey = (businessId: string) => `maispedido_pdv_${businessId}_offline_queue`;

export function pendingOfflineOrders(businessId: string): QueuedOrder[] {
  try {
    const value = window.localStorage.getItem(queueKey(businessId));
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function save(businessId: string, queue: QueuedOrder[]) {
  try {
    if (queue.length) window.localStorage.setItem(queueKey(businessId), JSON.stringify(queue));
    else window.localStorage.removeItem(queueKey(businessId));
  } catch {
    // Armazenamento bloqueado: não há onde guardar, e o erro de rede original já foi mostrado.
    throw new ApiError('Sem conexão com o servidor e sem espaço para guardar o pedido neste computador.', 0);
  }
  window.dispatchEvent(new CustomEvent(OFFLINE_ORDERS_EVENT, { detail: { businessId, count: queue.length } }));
}

/**
 * Falha de rede (servidor fora do ar, internet caiu) ou temporária (502/503/504, como o mapa fora do ar), e não
 * recusa do servidor: o pedido fica guardado para tentar de novo, em vez de ser descartado.
 */
export const isNetworkError = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504);

const randomId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Guarda o pedido para envio posterior e devolve um pedido provisório para o quadro.
 * O número provisório segue o maior número conhecido; o servidor pode dar outro ao receber.
 */
export function queueOfflineOrder(
  businessId: string,
  payload: StaffOrderPayload,
  lastKnownNumber: number,
  now = new Date()
): StorefrontOrder {
  const queue = pendingOfflineOrders(businessId);
  const externalId = `${OFFLINE_ID_PREFIX}${randomId()}`;
  const createdAt = now.toISOString();
  const highest = Math.max(lastKnownNumber, ...queue.map((item) => item.provisional.orderNumber));
  const items = payload.items.map((item) => ({
    ...item,
    productId: item.productId ?? '',
    total: round(item.unitPrice * item.quantity)
  }));
  const subtotal = round(items.reduce((sum, item) => sum + item.total, 0));
  const deliveryFee = payload.fulfillment === 'delivery' ? (payload.deliveryFee ?? 0) : 0;
  const provisional = {
    id: externalId,
    publicToken: '',
    businessId,
    orderNumber: highest + 1,
    source: 'pdv',
    externalId,
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    fulfillment: payload.fulfillment,
    tableNumber: payload.tableNumber,
    address: payload.address,
    addressText: payload.addressText,
    items,
    subtotal,
    deliveryFee,
    total: round(subtotal + deliveryFee),
    payment: /pix/i.test(payload.paymentLabel ?? '')
      ? 'pix'
      : /cart/i.test(payload.paymentLabel ?? '')
        ? 'card'
        : 'cash',
    paymentLabel: payload.paymentLabel,
    note: payload.note,
    status: payload.status ?? 'waiting',
    acceptedAt: payload.status === 'preparing' ? createdAt : undefined,
    createdAt,
    updatedAt: createdAt
  } as StorefrontOrder;
  save(businessId, [
    ...queue,
    {
      externalId,
      payload: { ...payload, externalId, createdAt } as StaffOrderPayload,
      provisional,
      queuedAt: createdAt
    }
  ]);
  return provisional;
}

const flushing = new Set<string>();

/**
 * Envia os pedidos guardados, na ordem em que foram lançados. Para no primeiro erro de rede
 * (o resto tenta de novo depois); pedido recusado pelo servidor sai da fila e é avisado.
 */
export async function flushOfflineOrders(businessId: string): Promise<FlushResult | null> {
  if (flushing.has(businessId)) return null;
  const queue = pendingOfflineOrders(businessId);
  if (!queue.length) return null;
  flushing.add(businessId);
  const result: FlushResult = { sent: [], rejected: [], remaining: queue.length };
  try {
    for (const item of queue) {
      try {
        const saved = await api.createStaffOrder(item.payload);
        result.sent.push({ provisional: item.provisional, saved });
      } catch (error) {
        if (isNetworkError(error)) break;
        // 401 (sessão expirou): mantém na fila para quando entrar de novo.
        if (error instanceof ApiError && error.status === 401) break;
        result.rejected.push({
          provisional: item.provisional,
          message: error instanceof Error ? error.message : 'Pedido recusado.'
        });
      }
    }
    const done = new Set([...result.sent, ...result.rejected].map((entry) => entry.provisional.externalId));
    // Relê a fila: um pedido novo pode ter sido guardado enquanto o envio acontecia.
    const left = pendingOfflineOrders(businessId).filter((item) => !done.has(item.externalId));
    save(businessId, left);
    result.remaining = left.length;
    return result;
  } finally {
    flushing.delete(businessId);
  }
}
