import type { StorefrontOrder, StorefrontSettings } from '../types';

/**
 * Prazo de verdade: o tempo prometido ao cliente acompanha a fila da cozinha, em vez de ficar sempre no número
 * fixo da configuração. Com a cozinha cheia além de um limite, o freio automático pausa a loja por alguns minutos
 * (no cardápio digital e no iFood), para não aceitar pedidos que vão atrasar.
 */

export interface RushSettings {
  /** Prazo calculado pela fila. Desligado: vale o prazo fixo. */
  enabled: boolean;
  /** Quantos pedidos a cozinha prepara ao mesmo tempo sem atrasar. */
  kitchenCapacity: number;
  /** Minutos a mais para cada pedido na fila além da capacidade. */
  minutesPerExtraOrder: number;
  /** Pausa a loja quando o prazo de entrega chega a este valor. 0 = nunca pausa. */
  pauseAboveMinutes: number;
  /** Por quanto tempo a pausa automática dura. */
  pauseMinutes: number;
}

export const DEFAULT_RUSH: RushSettings = {
  enabled: false,
  kitchenCapacity: 4,
  minutesPerExtraOrder: 5,
  pauseAboveMinutes: 0,
  pauseMinutes: 20
};

const whole = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
};

export function sanitizeRush(value: unknown, previous: RushSettings = DEFAULT_RUSH): RushSettings {
  const input = value && typeof value === 'object' ? (value as Partial<Record<keyof RushSettings, unknown>>) : {};
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : previous.enabled,
    kitchenCapacity: whole(input.kitchenCapacity, 1, 100, previous.kitchenCapacity),
    minutesPerExtraOrder: whole(input.minutesPerExtraOrder, 1, 60, previous.minutesPerExtraOrder),
    pauseAboveMinutes: whole(input.pauseAboveMinutes, 0, 600, previous.pauseAboveMinutes),
    pauseMinutes: whole(input.pauseMinutes, 5, 240, previous.pauseMinutes)
  };
}

/** Agendado para mais de uma hora à frente ainda não pesa na cozinha. */
const SCHEDULED_LOAD_WINDOW_MS = 60 * 60_000;

/** Pedidos que estão ocupando a cozinha agora: aguardando aceite ou em preparo (pago ou sem pagamento online). */
export function kitchenLoad(orders: StorefrontOrder[], now = Date.now()) {
  return orders.filter((order) => {
    if (order.status !== 'waiting' && order.status !== 'preparing') return false;
    // Pix automático ainda não pago: o pedido nem foi para a cozinha.
    if (order.awaitingPayment) return false;
    if (order.scheduledFor && Date.parse(order.scheduledFor) - now > SCHEDULED_LOAD_WINDOW_MS) return false;
    return true;
  }).length;
}

export type LiveEstimate = {
  delivery: number;
  pickup: number;
  /** Minutos somados pela fila (0 quando a cozinha está folgada ou o cálculo está desligado). */
  extraMinutes: number;
  activeOrders: number;
};

const roundUp5 = (minutes: number) => Math.ceil(minutes / 5) * 5;

export function liveEstimate(
  settings: Pick<StorefrontSettings, 'estimatedDeliveryMinutes' | 'estimatedPickupMinutes' | 'rush'>,
  activeOrders: number
): LiveEstimate {
  const rush = settings.rush;
  const extra =
    rush?.enabled && activeOrders > rush.kitchenCapacity
      ? roundUp5((activeOrders - rush.kitchenCapacity) * rush.minutesPerExtraOrder)
      : 0;
  return {
    delivery: settings.estimatedDeliveryMinutes + extra,
    pickup: settings.estimatedPickupMinutes + extra,
    extraMinutes: extra,
    activeOrders
  };
}

/** O freio deve pausar a loja agora? */
export function shouldPauseForRush(settings: Pick<StorefrontSettings, 'rush'>, estimate: LiveEstimate) {
  const rush = settings.rush;
  return Boolean(rush?.enabled && rush.pauseAboveMinutes > 0 && estimate.delivery >= rush.pauseAboveMinutes);
}

/** A pausa automática ainda vale? */
export const rushPaused = (settings: Pick<StorefrontSettings, 'rushPause'>, now = Date.now()) =>
  Boolean(settings.rushPause && Date.parse(settings.rushPause.until) > now);
