import type { OrderFulfillment, StorefrontOrderStatus } from '../types';

/**
 * Linha do tempo do pedido: cada mudança de etapa fica gravada com a hora (statusHistory). Serve para o detalhe do
 * pedido no PDV ("feito 08:17 · aceito 08:17 · saiu 08:21 · entregue 08:38") e para o tempo de preparo sugerido.
 */

export type StatusStep = { status: StorefrontOrderStatus; at: string };

/** Limite de passos guardados por pedido (reabrir e cancelar várias vezes não faz a lista crescer sem fim). */
const MAX_STEPS = 30;

/** Acrescenta a etapa ao histórico. A mesma etapa repetida em seguida não vira um passo novo. */
export function appendStatusStep(history: StatusStep[] | undefined, status: StorefrontOrderStatus, at: string) {
  const current = history ?? [];
  if (current[current.length - 1]?.status === status) return current;
  return [...current, { status, at }].slice(-MAX_STEPS);
}

type TimelineOrder = {
  createdAt?: string;
  status: StorefrontOrderStatus;
  fulfillment?: OrderFulfillment;
  acceptedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  statusHistory?: StatusStep[];
};

export type TimelineStep = {
  id: 'created' | 'preparing' | 'ready' | 'delivery' | 'finished' | 'cancelled';
  label: string;
  /** Hora em que a etapa aconteceu (ISO); sem hora quando ainda não aconteceu ou o pedido é antigo. */
  at?: string;
  done: boolean;
  /** A etapa em que o pedido está agora. */
  current: boolean;
};

type FlowStatus = 'waiting' | 'preparing' | 'ready' | 'delivery' | 'finished';

/** Etapas do pedido conforme o tipo: só a entrega passa por "em rota". */
export function orderFlow(fulfillment?: OrderFulfillment): FlowStatus[] {
  return fulfillment === 'delivery'
    ? ['waiting', 'preparing', 'ready', 'delivery', 'finished']
    : ['waiting', 'preparing', 'ready', 'finished'];
}

const lastAt = (history: StatusStep[], status: StorefrontOrderStatus) =>
  [...history].reverse().find((step) => step.status === status)?.at;

/** Nome da etapa "pronto" conforme o tipo do pedido. */
export function readyLabel(fulfillment?: OrderFulfillment) {
  return fulfillment === 'pickup' ? 'Pronto para retirada' : fulfillment === 'table' ? 'Pronto para servir' : 'Pronto';
}

/**
 * Os passos do pedido, na ordem. Pedido cancelado mostra até onde chegou e termina em "Cancelado". Pedidos de antes
 * do histórico usam as horas que já existiam (aceite, entrega, cancelamento).
 */
export function orderTimeline(order: TimelineOrder): TimelineStep[] {
  const history = order.statusHistory ?? [];
  const cancelled = order.status === 'cancelled';
  const flow = orderFlow(order.fulfillment);
  const delivery = order.fulfillment === 'delivery';
  // Retirada e mesa de antes da etapa "pronto" passavam por "delivery": conta como pronto.
  const normalize = (status: StorefrontOrderStatus) => (!delivery && status === 'delivery' ? 'ready' : status);
  // Até onde o pedido chegou: a etapa atual ou, se cancelado, a última etapa antes do cancelamento.
  const reached = normalize(
    cancelled ? ([...history].reverse().find((step) => step.status !== 'cancelled')?.status ?? 'waiting') : order.status
  );
  const reachedIndex = Math.max(0, flow.indexOf(reached as FlowStatus));
  const at: Record<FlowStatus, string | undefined> = {
    waiting: order.createdAt,
    preparing: lastAt(history, 'preparing') ?? order.acceptedAt,
    ready: lastAt(history, 'ready') ?? (delivery ? undefined : lastAt(history, 'delivery')),
    delivery: lastAt(history, 'delivery'),
    finished: lastAt(history, 'finished') ?? order.deliveredAt
  };
  const labels: Record<FlowStatus, string> = {
    waiting: 'Pedido feito',
    preparing: 'Aceito e em preparo',
    ready: readyLabel(order.fulfillment),
    delivery: 'Saiu para entrega',
    finished: 'Concluído'
  };
  const steps: TimelineStep[] = flow.map((status, index) => ({
    id: status === 'waiting' ? 'created' : status,
    label: labels[status],
    at: index <= reachedIndex ? at[status] : undefined,
    done: index <= reachedIndex,
    current: !cancelled && index === reachedIndex
  }));
  if (!cancelled) return steps;
  return [
    ...steps.filter((step) => step.done && step.id !== 'finished'),
    {
      id: 'cancelled',
      label: 'Cancelado',
      at: order.cancelledAt ?? lastAt(history, 'cancelled'),
      done: true,
      current: true
    }
  ];
}

/**
 * Minutos do aceite até o fim do atendimento, a mesma medida dos tempos da loja: na entrega, até o pedido chegar ao
 * cliente (concluído); no balcão e na mesa, até ficar pronto. Null sem as duas horas.
 */
export function preparationTook(order: TimelineOrder) {
  const history = order.statusHistory ?? [];
  const start = Date.parse(lastAt(history, 'preparing') ?? order.acceptedAt ?? '');
  const end = Date.parse(
    (order.fulfillment === 'delivery'
      ? (lastAt(history, 'finished') ?? order.deliveredAt)
      : (lastAt(history, 'ready') ?? lastAt(history, 'delivery'))) ?? ''
  );
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / 60_000);
}

export type PrepSuggestion = {
  counterMin: number;
  counterMax: number;
  deliveryMin: number;
  deliveryMax: number;
  /** Quantos pedidos entraram na conta de cada grupo. */
  samples: { counter: number; delivery: number };
};

/** Pedidos de cada grupo necessários para sugerir um tempo. */
export const MIN_SAMPLES = 5;
const DAYS = 14;

const roundUp5 = (minutes: number) => Math.min(180, Math.max(5, Math.ceil(minutes / 5) * 5));

function percentile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * (sorted.length - 1) + 0.5))];
}

/**
 * Tempo sugerido pelo histórico da loja (últimos 14 dias): o mínimo é a mediana do tempo de verdade e o
 * máximo cobre 8 em cada 10 pedidos, arredondados para 5 minutos. Sem pedidos suficientes num grupo, mantém o tempo
 * atual daquele grupo. Devolve null quando nenhum grupo tem pedidos suficientes.
 */
export function suggestPrepTimes(
  orders: (TimelineOrder & { createdAt: string })[],
  current: { counterMin: number; counterMax: number; deliveryMin: number; deliveryMax: number },
  now = Date.now()
): PrepSuggestion | null {
  const since = now - DAYS * 86_400_000;
  const counter: number[] = [];
  const delivery: number[] = [];
  for (const order of orders) {
    if (order.status === 'cancelled' || Date.parse(order.createdAt) < since) continue;
    const took = preparationTook(order);
    // Mais de 3 horas é pedido esquecido aberto, não preparo.
    if (took === null || took > 180) continue;
    (order.fulfillment === 'delivery' ? delivery : counter).push(took);
  }
  const group = (values: number[], min: number, max: number) => {
    if (values.length < MIN_SAMPLES) return { min, max };
    const suggestedMin = roundUp5(percentile(values, 0.5));
    return { min: suggestedMin, max: Math.max(suggestedMin, roundUp5(percentile(values, 0.8))) };
  };
  if (counter.length < MIN_SAMPLES && delivery.length < MIN_SAMPLES) return null;
  const c = group(counter, current.counterMin, current.counterMax);
  const d = group(delivery, current.deliveryMin, current.deliveryMax);
  return {
    counterMin: c.min,
    counterMax: c.max,
    deliveryMin: d.min,
    deliveryMax: d.max,
    samples: { counter: counter.length, delivery: delivery.length }
  };
}

type PrepTimesBase = { counterMin: number; counterMax: number; deliveryMin: number; deliveryMax: number };

/**
 * Junta a sugestão do servidor (calculada com 0 para os grupos sem pedidos suficientes) com os tempos atuais:
 * o grupo sem pedidos suficientes fica como está.
 */
export function mergePrepSuggestion(
  suggestion: PrepSuggestion,
  current: PrepTimesBase,
  minSamples = MIN_SAMPLES
): PrepSuggestion {
  const counter = suggestion.samples.counter >= minSamples;
  const delivery = suggestion.samples.delivery >= minSamples;
  return {
    counterMin: counter ? suggestion.counterMin : current.counterMin,
    counterMax: counter ? suggestion.counterMax : current.counterMax,
    deliveryMin: delivery ? suggestion.deliveryMin : current.deliveryMin,
    deliveryMax: delivery ? suggestion.deliveryMax : current.deliveryMax,
    samples: suggestion.samples
  };
}

/** A sugestão se afasta do configurado (10 minutos ou mais em algum tempo): vale avisar a loja. */
export function prepSuggestionDiffers(suggestion: PrepSuggestion, current: PrepTimesBase, threshold = 10) {
  return (['counterMin', 'counterMax', 'deliveryMin', 'deliveryMax'] as const).some(
    (key) => Math.abs(suggestion[key] - current[key]) >= threshold
  );
}
