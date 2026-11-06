import type { StorefrontOrder, StorefrontSettings } from '../types';

/**
 * Cashback: parte do valor dos produtos volta ao cliente como crédito quando o
 * pedido é concluído, para usar no próximo pedido do cardápio digital.
 *
 * Não há saldo guardado em lugar nenhum: ele é calculado a partir dos pedidos do
 * cliente (créditos dos pedidos concluídos, usos dos pedidos não cancelados).
 * Cancelar ou reabrir um pedido corrige o saldo sozinho.
 */

/**
 * Cashback em pausa: ninguém ganha nem usa crédito, e a tela e a automação ficam fora do ar. As regras da loja e o
 * saldo já calculado ficam guardados. Para voltar, troque para false e confirme o telefone do cliente antes de ele
 * usar o saldo: hoje, quem digita o número de outra pessoa consegue ver e gastar o crédito dela.
 */
export const CASHBACK_PAUSED: boolean = true;

export type CashbackConfig = { enabled: boolean; percent: number; minimumOrder: number; validityDays: number };

export const DEFAULT_CASHBACK: CashbackConfig = { enabled: false, percent: 5, minimumOrder: 0, validityDays: 60 };

const cents = (value: number) => Math.round(value * 100) / 100;
const DAY = 86_400_000;

export function cashbackConfig(settings: Partial<StorefrontSettings> | null | undefined): CashbackConfig {
  return {
    enabled: Boolean(settings?.cashbackEnabled),
    percent: settings?.cashbackPercent ?? DEFAULT_CASHBACK.percent,
    minimumOrder: settings?.cashbackMinimumOrder ?? DEFAULT_CASHBACK.minimumOrder,
    validityDays: settings?.cashbackValidityDays ?? DEFAULT_CASHBACK.validityDays
  };
}

type OrderValues = Pick<StorefrontOrder, 'subtotal' | 'discount' | 'discountKind' | 'cashbackUsed'>;

/** Desconto do cupom sobre os produtos (o de entrega grátis desconta só a taxa). */
const productDiscount = (order: Pick<StorefrontOrder, 'subtotal' | 'discount' | 'discountKind'>) =>
  order.discountKind === 'free_delivery' ? 0 : Math.min(order.discount ?? 0, order.subtotal);

/** Valor que gera cashback: os produtos, sem o que já foi pago com cupom ou com cashback. */
export const cashbackBase = (order: OrderValues) =>
  Math.max(0, cents(order.subtotal - productDiscount(order) - (order.cashbackUsed ?? 0)));

/** Crédito que um pedido concluído gera agora, ou null se não gera. */
export function cashbackEarning(
  order: OrderValues & Pick<StorefrontOrder, 'totalPending'>,
  config: CashbackConfig,
  now = new Date()
) {
  if (!config.enabled || order.totalPending || config.percent <= 0) return null;
  const base = cashbackBase(order);
  if (base <= 0 || base < config.minimumOrder) return null;
  const amount = cents((base * config.percent) / 100);
  if (amount < 0.01) return null;
  return {
    amount,
    earnedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + config.validityDays * DAY).toISOString()
  };
}

export type CashbackBalance = { balance: number; nextExpiry: { amount: number; expiresAt: string } | null };

/**
 * Saldo do cliente a partir dos pedidos dele. Os usos consomem primeiro o crédito
 * que vence antes (e que ainda valia na data do uso).
 */
export function cashbackBalance(orders: StorefrontOrder[], now = new Date()): CashbackBalance {
  type Lot = { remaining: number; expiresAt: number };
  const events: (
    | { kind: 'earn'; at: number; amount: number; expiresAt: number }
    | { kind: 'use'; at: number; amount: number }
  )[] = [];
  for (const order of orders) {
    if (order.status === 'finished' && order.cashbackEarned && order.cashbackEarnedAt && order.cashbackExpiresAt) {
      events.push({
        kind: 'earn',
        at: Date.parse(order.cashbackEarnedAt),
        amount: order.cashbackEarned,
        expiresAt: Date.parse(order.cashbackExpiresAt)
      });
    }
    if (order.status !== 'cancelled' && order.cashbackUsed)
      events.push({ kind: 'use', at: Date.parse(order.createdAt), amount: order.cashbackUsed });
  }
  events.sort((a, b) => a.at - b.at || (a.kind === 'earn' ? -1 : 1));
  const lots: Lot[] = [];
  for (const event of events) {
    if (event.kind === 'earn') {
      lots.push({ remaining: event.amount, expiresAt: event.expiresAt });
      continue;
    }
    let toUse = event.amount;
    for (const lot of [...lots].sort((a, b) => a.expiresAt - b.expiresAt)) {
      if (toUse <= 0) break;
      if (lot.expiresAt <= event.at || lot.remaining <= 0) continue;
      const taken = Math.min(lot.remaining, toUse);
      lot.remaining = cents(lot.remaining - taken);
      toUse = cents(toUse - taken);
    }
  }
  const valid = lots
    .filter((lot) => lot.remaining > 0 && lot.expiresAt > now.getTime())
    .sort((a, b) => a.expiresAt - b.expiresAt);
  const balance = cents(valid.reduce((sum, lot) => sum + lot.remaining, 0));
  const first = valid[0];
  return {
    balance,
    nextExpiry: first ? { amount: first.remaining, expiresAt: new Date(first.expiresAt).toISOString() } : null
  };
}

/** Quanto do saldo pode pagar este pedido: até o valor dos produtos depois do cupom. */
export const cashbackToUse = (
  balance: number,
  order: Pick<StorefrontOrder, 'subtotal' | 'discount' | 'discountKind'>
) => cents(Math.max(0, Math.min(balance, order.subtotal - productDiscount(order))));
