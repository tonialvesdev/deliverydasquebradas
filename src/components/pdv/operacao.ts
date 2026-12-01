import type { StorefrontOrderStatus } from '../../types';
import type { CancelReasonId } from '../../utils/cancelamento';
import { orderFulfillment } from './orders';
import type { PdvFulfillment, PdvOrder } from './types';

/**
 * Regras do quadro que não dependem de tela: filtros, ordenação, pedidos atrasados e o termômetro da operação
 * (o que deu errado nas últimas 2 horas e o que fazer para não repetir).
 */

/** Etapa do pedido no servidor (o quadro guarda o cancelado como "finalizado" marcado). */
export const pdvStatus = (order: PdvOrder): StorefrontOrderStatus => (order.cancelled ? 'cancelled' : order.stage);

/* ---------- atraso ---------- */

/** Pedido novo esperando aceite há mais que isso já pesa para o cliente. */
export const ACCEPT_LIMIT_MIN = 5;

/** Minutos de atraso do pedido agora (0 quando está no prazo): aceite demorado ou preparo além do prazo. */
export function lateMinutes(order: PdvOrder, now = Date.now()) {
  if (order.cancelled || order.offline) return 0;
  if (order.stage === 'waiting') {
    // Agendado espera a hora dele: não é atraso.
    if (order.scheduledFor && Date.parse(order.scheduledFor) > now) return 0;
    const created = Date.parse(order.createdAt ?? '');
    if (!Number.isFinite(created)) return 0;
    return Math.max(0, Math.floor((now - created) / 60_000) - ACCEPT_LIMIT_MIN);
  }
  if (order.stage === 'preparing' && order.prepDeadlineAt)
    return Math.max(0, Math.floor((now - order.prepDeadlineAt) / 60_000));
  return 0;
}

/* ---------- filtros ---------- */

export type BoardFilters = {
  channel: 'all' | NonNullable<PdvOrder['source']>;
  fulfillment: 'all' | PdvFulfillment;
  situation: 'all' | 'late' | 'scheduled' | 'cancelled' | 'attention';
};

export const NO_FILTERS: BoardFilters = { channel: 'all', fulfillment: 'all', situation: 'all' };

export const CHANNEL_OPTIONS: { id: BoardFilters['channel']; label: string }[] = [
  { id: 'all', label: 'Todos os canais' },
  { id: 'PDV', label: 'Balcão (PDV)' },
  { id: 'Site', label: 'Cardápio digital' },
  { id: 'WhatsApp', label: 'WhatsApp' },
  { id: 'iFood', label: 'iFood' }
];

export const FULFILLMENT_OPTIONS: { id: BoardFilters['fulfillment']; label: string }[] = [
  { id: 'all', label: 'Todos os tipos' },
  { id: 'delivery', label: 'Entrega' },
  { id: 'pickup', label: 'Retirada' },
  { id: 'table', label: 'Mesa' }
];

export const SITUATION_OPTIONS: { id: BoardFilters['situation']; label: string }[] = [
  { id: 'all', label: 'Todas as situações' },
  { id: 'late', label: 'Atrasados' },
  { id: 'scheduled', label: 'Agendados' },
  { id: 'attention', label: 'Precisam de atenção' },
  { id: 'cancelled', label: 'Cancelados' }
];

/** Pedido com algo para a equipe resolver: cliente pediu cancelamento, falha com o iFood ou pagamento parado. */
const needsAttention = (order: PdvOrder) =>
  Boolean(order.ifood?.dispute || order.ifood?.syncError || order.pixStatus === 'claimed' || order.totalPending);

export function matchesBoardFilters(order: PdvOrder, filters: BoardFilters, now = Date.now()) {
  if (filters.channel !== 'all' && (order.source ?? 'Site') !== filters.channel) return false;
  if (filters.fulfillment !== 'all' && orderFulfillment(order) !== filters.fulfillment) return false;
  switch (filters.situation) {
    case 'late':
      return lateMinutes(order, now) > 0;
    case 'scheduled':
      return Boolean(order.scheduledFor) && !order.cancelled;
    case 'cancelled':
      return Boolean(order.cancelled);
    case 'attention':
      return needsAttention(order);
    default:
      return true;
  }
}

export const activeFilterCount = (filters: BoardFilters) =>
  Number(filters.channel !== 'all') + Number(filters.fulfillment !== 'all') + Number(filters.situation !== 'all');

/* ---------- ordenação ---------- */

export type BoardSort = 'recent' | 'oldest' | 'number' | 'late';

export const SORT_OPTIONS: { id: BoardSort; label: string }[] = [
  { id: 'recent', label: 'Mais recentes primeiro' },
  { id: 'oldest', label: 'Mais antigos primeiro' },
  { id: 'number', label: 'Número do pedido' },
  { id: 'late', label: 'Mais atrasados primeiro' }
];

export const isBoardSort = (value: unknown): value is BoardSort => SORT_OPTIONS.some((option) => option.id === value);

/** Ordena uma coluna. "Mais recentes" mantém a ordem do quadro (quem acabou de mudar de etapa fica no topo). */
export function sortBoardOrders(orders: PdvOrder[], sort: BoardSort, now = Date.now()) {
  if (sort === 'recent') return orders;
  const created = (order: PdvOrder) => Date.parse(order.createdAt ?? '') || 0;
  const sorted = [...orders];
  if (sort === 'oldest') sorted.sort((a, b) => created(a) - created(b) || a.id - b.id);
  if (sort === 'number') sorted.sort((a, b) => (a.ticketNumber ?? a.id) - (b.ticketNumber ?? b.id) || a.id - b.id);
  if (sort === 'late') sorted.sort((a, b) => lateMinutes(b, now) - lateMinutes(a, now) || created(a) - created(b));
  return sorted;
}

/* ---------- termômetro da operação ---------- */

export const PULSE_WINDOW_MIN = 120;

export type PulseLevel = 'ok' | 'attention' | 'critical';

export type PulseAction = 'enableAutoAccept' | 'raisePrepTime' | 'openStock' | 'pauseStore';

export type PulseTip = { id: string; text: string; reason: string; action?: PulseAction; actionLabel?: string };

export type OperationPulse = {
  level: PulseLevel;
  /** Cancelados nas últimas 2 horas, por motivo. */
  cancelled: { total: number; byReason: { id: CancelReasonId | 'ifood'; label: string; count: number }[] };
  /** Pedidos esperando aceite além do limite, agora. */
  waitingTooLong: number;
  /** Pedidos em preparo além do prazo, agora. */
  lateInKitchen: number;
  /** Pedidos feitos nas últimas 2 horas. */
  received: number;
  tips: PulseTip[];
};

const REASON_GROUPS: { id: CancelReasonId | 'ifood'; label: string }[] = [
  { id: 'store_busy', label: 'Loja sem condições' },
  { id: 'out_of_stock', label: 'Produto em falta' },
  { id: 'customer_gave_up', label: 'Cliente desistiu' },
  { id: 'out_of_area', label: 'Fora da área' },
  { id: 'payment_not_confirmed', label: 'Pagamento' },
  { id: 'duplicate', label: 'Duplicado' },
  { id: 'ifood', label: 'Pelo iFood' },
  { id: 'other', label: 'Outros' }
];

/**
 * Como está a operação agora: cancelamentos das últimas 2 horas por motivo, pedidos parados e recomendações que
 * a loja pode aplicar com um toque. Só dicas: nada muda sem a equipe confirmar.
 */
export function operationPulse(orders: PdvOrder[], options: { autoAccept: boolean; now?: number }): OperationPulse {
  const now = options.now ?? Date.now();
  const since = now - PULSE_WINDOW_MIN * 60_000;
  const recent = orders.filter((order) => {
    const at = Date.parse(order.cancelledAt ?? order.createdAt ?? '');
    return Number.isFinite(at) && at >= since && !order.offline;
  });
  const cancelledOrders = recent.filter((order) => order.cancelled);
  const counts = new Map<string, number>();
  for (const order of cancelledOrders) {
    const group = order.ifood?.cancelledByIfood ? 'ifood' : (order.cancelReason ?? 'other');
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  const byReason = REASON_GROUPS.filter((group) => counts.get(group.id)).map((group) => ({
    ...group,
    count: counts.get(group.id)!
  }));
  const open = orders.filter((order) => !order.cancelled && !order.offline);
  const waitingTooLong = open.filter((order) => order.stage === 'waiting' && lateMinutes(order, now) > 0).length;
  const lateInKitchen = open.filter((order) => order.stage === 'preparing' && lateMinutes(order, now) > 0).length;
  const count = (id: string) => counts.get(id) ?? 0;

  const tips: PulseTip[] = [];
  if (waitingTooLong > 0 && !options.autoAccept)
    tips.push({
      id: 'auto-accept',
      text: 'Ligue o aceite automático para nenhum pedido ficar esperando.',
      reason: `${waitingTooLong} ${waitingTooLong === 1 ? 'pedido espera' : 'pedidos esperam'} aceite há mais de ${ACCEPT_LIMIT_MIN} minutos.`,
      action: 'enableAutoAccept',
      actionLabel: 'Ligar aceite automático'
    });
  if (lateInKitchen >= 2 || count('store_busy') >= 2)
    tips.push({
      id: 'prep-time',
      text: 'Aumente o tempo de preparo em 10 minutos enquanto a cozinha está cheia.',
      reason:
        lateInKitchen >= 2
          ? `${lateInKitchen} pedidos passaram do prazo de preparo.`
          : `${count('store_busy')} pedidos cancelados por falta de condições de atender.`,
      action: 'raisePrepTime',
      actionLabel: '+10 minutos'
    });
  if (count('out_of_stock') >= 1)
    tips.push({
      id: 'stock',
      text: 'Marque como esgotado o que acabou, para o cliente não pedir de novo.',
      reason: `${count('out_of_stock')} ${count('out_of_stock') === 1 ? 'pedido cancelado' : 'pedidos cancelados'} por produto em falta.`,
      action: 'openStock',
      actionLabel: 'Abrir cardápio'
    });
  if (lateInKitchen >= 4 || waitingTooLong >= 4)
    tips.push({
      id: 'pause',
      text: 'Pause a loja por alguns minutos para a cozinha respirar.',
      reason: `${lateInKitchen + waitingTooLong} pedidos atrasados agora.`,
      action: 'pauseStore',
      actionLabel: 'Ver pausa da loja'
    });

  const late = waitingTooLong + lateInKitchen;
  const level: PulseLevel =
    cancelledOrders.length >= 3 || late >= 4
      ? 'critical'
      : cancelledOrders.length >= 1 || late >= 1
        ? 'attention'
        : 'ok';
  return {
    level,
    cancelled: { total: cancelledOrders.length, byReason },
    waitingTooLong,
    lateInKitchen,
    received: recent.length,
    tips
  };
}

/* ---------- cliente frequente ---------- */

/** A partir de quantos pedidos o cliente ganha o selo de frequente no cartão. */
export const FREQUENT_CUSTOMER_ORDERS = 5;

export const isFrequentCustomer = (order: PdvOrder) =>
  order.customerOrders >= FREQUENT_CUSTOMER_ORDERS && order.source !== 'iFood';
