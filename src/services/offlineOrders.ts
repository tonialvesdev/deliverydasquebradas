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
  /** Quando o servidor falhou pela primeira vez ao receber este pedido (erro temporário): conta o prazo de desistência. */
  failedSince?: string;
};
export type FlushResult = {
  sent: { provisional: StorefrontOrder; saved: StorefrontOrder }[];
  rejected: { provisional: StorefrontOrder; message: string }[];
  remaining: number;
};

export const OFFLINE_ORDERS_EVENT = 'deliverydq:offline-orders';
export const OFFLINE_ID_PREFIX = 'offline:';

const queueKey = (businessId: string) => `deliverydq_pdv_${businessId}_offline_queue`;

export function pendingOfflineOrders(businessId: string): QueuedOrder[] {
  try {
    const value = window.localStorage.getItem(queueKey(businessId));
    const parsed = value ? JSON.parse(value) : [];
    // Só entra o que tem o pedido provisório: um item quebrado (versão antiga, cópia editada) derrubaria o quadro.
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is QueuedOrder =>
            Boolean(item) &&
            typeof item.externalId === 'string' &&
            Boolean(item.payload) &&
            typeof item.provisional?.orderNumber === 'number' &&
            typeof item.provisional?.fulfillment === 'string'
        )
      : [];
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
    // Mesma regra do servidor (paymentKind): sem rótulo reconhecido, o pagamento fica a confirmar (Pix).
    payment: /dinheiro/i.test(payload.paymentLabel ?? '')
      ? 'cash'
      : /cart[aã]o/i.test(payload.paymentLabel ?? '')
        ? 'card'
        : 'pix',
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

/**
 * O servidor recusou o pedido como ele está (dados inválidos, sem permissão, plano): repetir não muda a resposta.
 * Os outros erros (500, 429, 408…) são do momento do servidor, e não do pedido.
 */
const isRefusal = (error: unknown) =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.status !== 429;

/** Erro temporário que não passa: depois disso o pedido sai da fila com aviso, para a equipe lançar de novo. */
export const OFFLINE_GIVE_UP_MS = 24 * 3_600_000;

const flushing = new Set<string>();

/**
 * Envia os pedidos guardados, na ordem em que foram lançados. Para no primeiro erro de rede
 * (o resto tenta de novo depois); pedido recusado pelo servidor sai da fila e é avisado.
 * Erro temporário do servidor (500, 429) mantém o pedido guardado para a próxima tentativa:
 * só sai da fila, com aviso, se o erro continuar por 24 horas.
 */
export async function flushOfflineOrders(businessId: string, now = Date.now()): Promise<FlushResult | null> {
  if (flushing.has(businessId)) return null;
  const queue = pendingOfflineOrders(businessId);
  if (!queue.length) return null;
  flushing.add(businessId);
  const result: FlushResult = { sent: [], rejected: [], remaining: queue.length };
  const failing = new Map<string, string>();
  try {
    for (const item of queue) {
      try {
        const saved = await api.createStaffOrder(item.payload);
        result.sent.push({ provisional: item.provisional, saved });
      } catch (error) {
        if (isNetworkError(error)) break;
        // 401 (sessão expirou): mantém na fila para quando entrar de novo.
        if (error instanceof ApiError && error.status === 401) break;
        const message = error instanceof Error ? error.message : 'Pedido recusado.';
        if (isRefusal(error)) {
          result.rejected.push({ provisional: item.provisional, message });
          continue;
        }
        const failedSince = item.failedSince ?? new Date(now).toISOString();
        if (now - Date.parse(failedSince) >= OFFLINE_GIVE_UP_MS) {
          result.rejected.push({
            provisional: item.provisional,
            message: `o servidor não conseguiu registrar depois de 24 horas de tentativas (${message})`
          });
          continue;
        }
        failing.set(item.externalId, failedSince);
        // Muitas requisições: os próximos também seriam barrados agora. Nos outros erros o problema pode ser
        // só deste pedido, então os seguintes são enviados (a hora de cada um vai junto e é respeitada).
        if (error instanceof ApiError && error.status === 429) break;
      }
    }
    const done = new Set([...result.sent, ...result.rejected].map((entry) => entry.provisional.externalId));
    // Relê a fila: um pedido novo pode ter sido guardado enquanto o envio acontecia.
    const left = pendingOfflineOrders(businessId)
      .filter((item) => !done.has(item.externalId))
      .map((item) => (failing.has(item.externalId) ? { ...item, failedSince: failing.get(item.externalId) } : item));
    save(businessId, left);
    result.remaining = left.length;
    return result;
  } finally {
    flushing.delete(businessId);
  }
}
