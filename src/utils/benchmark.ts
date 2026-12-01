import type { StorefrontOrder } from '../types';
import { phoneKey } from './crm';

/**
 * Comparação anônima com lojas parecidas. Cada loja só vê os próprios números e a MEDIANA do grupo, nunca o número
 * de outra loja. O grupo precisa ter pelo menos MIN_PEERS outras lojas ativas (com MIN_ORDERS pedidos no período);
 * se o grupo mais específico (mesmo segmento e estado) for pequeno, tenta o segmento no país, depois todas as lojas.
 * Com menos que isso, não há comparação: com poucas lojas, a mediana entregaria o número de alguém.
 */

export const MIN_PEERS = 5;
export const MIN_ORDERS = 20;
export const BENCHMARK_DAYS = 30;

export type MetricId = 'ticket' | 'ordersPerDay' | 'cancelRate' | 'rating' | 'repeatRate';

export const METRICS: Record<MetricId, { label: string; higherIsBetter: boolean; unit: 'brl' | 'number' | 'percent' }> =
  {
    ticket: { label: 'Ticket médio', higherIsBetter: true, unit: 'brl' },
    ordersPerDay: { label: 'Pedidos por dia', higherIsBetter: true, unit: 'number' },
    cancelRate: { label: 'Cancelamentos', higherIsBetter: false, unit: 'percent' },
    rating: { label: 'Nota dos clientes', higherIsBetter: true, unit: 'number' },
    repeatRate: { label: 'Clientes que pediram 2 vezes ou mais', higherIsBetter: true, unit: 'percent' }
  };

export type StoreMetrics = {
  businessId: string;
  segment: string;
  state: string;
  orders: number;
  values: Partial<Record<MetricId, number>>;
};

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Números de uma loja nos últimos `days` dias. Nota só com 5 avaliações ou mais. */
export function storeMetrics(
  store: { businessId: string; segment: string; state: string },
  orders: StorefrontOrder[],
  now: number,
  days = BENCHMARK_DAYS
): StoreMetrics {
  const since = now - days * 86_400_000;
  const recent = orders.filter((order) => Date.parse(order.createdAt) >= since && Date.parse(order.createdAt) <= now);
  const valid = recent.filter((order) => order.status !== 'cancelled' && !order.totalPending);
  const revenue = valid.reduce((sum, order) => sum + order.total, 0);
  const reviews = valid.filter((order) => order.review);
  const perCustomer = new Map<string, number>();
  for (const order of valid) {
    const key = phoneKey(order.customerPhone ?? '');
    if (key.length >= 10) perCustomer.set(key, (perCustomer.get(key) ?? 0) + 1);
  }
  const values: StoreMetrics['values'] = {
    ticket: valid.length ? round(revenue / valid.length) : undefined,
    ordersPerDay: round(valid.length / days, 1),
    cancelRate: recent.length ? round(((recent.length - valid.length) / recent.length) * 100, 1) : undefined,
    rating:
      reviews.length >= 5
        ? round(reviews.reduce((sum, order) => sum + order.review!.rating, 0) / reviews.length, 1)
        : undefined,
    repeatRate: perCustomer.size
      ? round(([...perCustomer.values()].filter((count) => count >= 2).length / perCustomer.size) * 100, 1)
      : undefined
  };
  return { ...store, orders: valid.length, values };
}

export function median(values: number[]) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export type Comparison = {
  group: string;
  peers: number;
  metrics: {
    id: MetricId;
    own: number;
    median: number;
    /** Diferença em % sobre a mediana (positivo = acima). */
    diffPercent: number;
    better: boolean;
  }[];
};

/** Compara a loja com o grupo mais específico que tenha lojas suficientes. null = não há grupo grande o bastante. */
export function compareWithPeers(own: StoreMetrics, all: StoreMetrics[]): Comparison | null {
  const active = all.filter((store) => store.businessId !== own.businessId && store.orders >= MIN_ORDERS);
  const groups: { label: string; peers: StoreMetrics[] }[] = [
    {
      label: `${own.segment} em ${own.state}`,
      peers: active.filter((store) => store.segment === own.segment && store.state === own.state)
    },
    { label: `${own.segment} no Brasil`, peers: active.filter((store) => store.segment === own.segment) },
    { label: 'deliveries do Delivery das Quebradas', peers: active }
  ];
  // Sem segmento informado, só o grupo geral faz sentido.
  const chosen = (own.segment ? groups : groups.slice(2)).find((group) => group.peers.length >= MIN_PEERS);
  if (!chosen) return null;
  const metrics: Comparison['metrics'] = [];
  for (const id of Object.keys(METRICS) as MetricId[]) {
    const mine = own.values[id];
    const values = chosen.peers
      .map((store) => store.values[id])
      .filter((value): value is number => value !== undefined);
    // A mediana de uma métrica também precisa de lojas suficientes (ex.: poucas têm nota).
    const middle = values.length >= MIN_PEERS ? median(values) : undefined;
    if (mine === undefined || middle === undefined) continue;
    const diffPercent = middle ? Math.round(((mine - middle) / middle) * 100) : 0;
    metrics.push({
      id,
      own: mine,
      median: round(middle, 2),
      diffPercent,
      better: METRICS[id].higherIsBetter ? mine >= middle : mine <= middle
    });
  }
  return { group: chosen.label, peers: chosen.peers.length, metrics };
}
