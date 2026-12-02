import type { StorefrontOrder } from '../../types';
import { itemDetails } from '../../utils/productOptions';
import type { PrepTimes } from '../pdv/types';

/** Regras da tela da cozinha (KDS) que não dependem de tela: fila, prazos e prontos. */

export type KitchenTicket = {
  id: string;
  number: number;
  customer: string;
  /** "Delivery", "Retirada" ou "Mesa 4". */
  service: string;
  fulfillment: StorefrontOrder['fulfillment'];
  items: { quantity: number; name: string; details?: string }[];
  note?: string;
  startedAt: number;
  deadline: number;
};

export type ReadyTicket = { id: string; number: number; service: string; readyAt: number };

export type Urgency = 'ok' | 'soon' | 'late';

/** Pedidos prontos que ainda aparecem na coluna "Prontos". */
export const READY_VISIBLE_MS = 30 * 60_000;
/** Faltando menos que isto para o prazo, o pedido fica amarelo. */
const SOON_MS = 5 * 60_000;

const serviceOf = (order: StorefrontOrder) =>
  order.fulfillment === 'table'
    ? `Mesa ${order.tableNumber ?? '?'}`
    : order.fulfillment === 'pickup'
      ? 'Retirada'
      : 'Delivery';

/** Mesmo prazo do quadro do PDV: entrega usa o tempo máximo do delivery; balcão e mesa, o do balcão. */
export const prepMinutes = (order: StorefrontOrder, prepTimes: PrepTimes) =>
  order.fulfillment === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax;

/** Pedidos em preparo, do prazo mais apertado para o mais folgado. */
export function kitchenQueue(orders: StorefrontOrder[], prepTimes: PrepTimes): KitchenTicket[] {
  return orders
    .filter((order) => order.status === 'preparing')
    .map((order) => {
      const startedAt = new Date(order.acceptedAt || order.updatedAt || order.createdAt).getTime();
      return {
        id: order.id,
        number: order.orderNumber,
        customer: order.customerName,
        service: serviceOf(order),
        fulfillment: order.fulfillment,
        items: order.items.map((item) => ({
          quantity: item.quantity,
          name: item.name,
          details: itemDetails(item) || undefined
        })),
        note: order.note?.trim() || undefined,
        startedAt,
        deadline: startedAt + prepMinutes(order, prepTimes) * 60_000
      };
    })
    .sort((a, b) => a.deadline - b.deadline || a.number - b.number);
}

/** Pedidos que a cozinha marcou como prontos nos últimos 30 minutos, o mais recente primeiro. */
export function recentlyReady(orders: StorefrontOrder[], now: number): ReadyTicket[] {
  return orders
    .filter((order) => order.status === 'ready' || order.status === 'delivery')
    .map((order) => ({
      id: order.id,
      number: order.orderNumber,
      service: serviceOf(order),
      readyAt: new Date(order.updatedAt).getTime()
    }))
    .filter((ticket) => now - ticket.readyAt <= READY_VISIBLE_MS)
    .sort((a, b) => b.readyAt - a.readyAt);
}

export function urgencyOf(ticket: Pick<KitchenTicket, 'deadline'>, now: number): Urgency {
  if (ticket.deadline <= now) return 'late';
  return ticket.deadline - now <= SOON_MS ? 'soon' : 'ok';
}

/** "mm:ss" até o prazo; depois dele, o tempo de atraso. */
export function timerText(deadline: number, now: number) {
  const seconds = Math.floor(Math.abs(deadline - now) / 1000);
  const minutes = Math.floor(seconds / 60);
  // Passou de uma hora: "2h 15min" ou "3 dias" (antes saía "3459:27").
  if (minutes >= 60) return longText(minutes);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function longText(minutes: number) {
  if (minutes >= 24 * 60) {
    const days = Math.floor(minutes / (24 * 60));
    return days === 1 ? '1 dia' : `${days} dias`;
  }
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}min`;
}

export function elapsedText(since: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < 1) return 'agora';
  return minutes < 60 ? `há ${minutes} min` : `há ${longText(minutes)}`;
}

/** Itens riscados pela cozinha, só dos pedidos que continuam na fila (os outros são esquecidos). */
export function pruneChecked(checked: Record<string, number[]>, queue: KitchenTicket[]) {
  const ids = new Set(queue.map((ticket) => ticket.id));
  return Object.fromEntries(Object.entries(checked).filter(([id]) => ids.has(id)));
}
