import type { AbandonedCheckout, StorefrontOrder } from '../../src/types';
import { cashbackBalance } from '../../src/utils/cashback';
import { phoneKey } from '../../src/utils/crm';

/** Sem mexer no checkout por este tempo, o cliente abandonou o pedido. */
export const ABANDONED_AFTER_MS = 20 * 60_000;
const DAY = 86_400_000;

export type RecoveryCheckout = AbandonedCheckout & { idleMinutes: number };

export type RecoverySummary = {
  carts: RecoveryCheckout[];
  /** Pessoas preenchendo o checkout agora (ainda não contam como abandono). */
  inProgress: number;
  stats: { abandoned: number; contacted: number; recovered: number; recoveredValue: number };
};

/**
 * Situação real de cada checkout: vira "converted" se o mesmo telefone fez pedido
 * depois de começar o checkout (pelo cardápio, PDV ou WhatsApp). Só entram os que
 * já foram abandonados; os em andamento são só contados.
 */
export function recoverySummary(
  checkouts: AbandonedCheckout[],
  orders: StorefrontOrder[],
  now = new Date()
): RecoverySummary {
  const valid = orders.filter((order) => order.status !== 'cancelled');
  const carts: RecoveryCheckout[] = [];
  let inProgress = 0;
  for (const checkout of checkouts) {
    const idleMs = now.getTime() - Date.parse(checkout.updatedAt);
    let current: AbandonedCheckout = checkout;
    if (checkout.status !== 'converted') {
      const key = phoneKey(checkout.customerPhone);
      const order = valid
        .filter((item) => phoneKey(item.customerPhone) === key && item.createdAt >= checkout.createdAt)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (order) current = { ...checkout, status: 'converted', convertedOrderNumber: order.orderNumber };
    }
    // Quem finalizou sem nunca ter abandonado (pedido normal) não aparece no recuperador.
    if (current.status === 'converted' && !current.contactedAt) continue;
    if (current.status === 'open' && idleMs < ABANDONED_AFTER_MS) {
      inProgress += 1;
      continue;
    }
    carts.push({ ...current, idleMinutes: Math.floor(idleMs / 60_000) });
  }
  carts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const recovered = carts.filter((cart) => cart.status === 'converted');
  return {
    carts,
    inProgress,
    stats: {
      abandoned: carts.length,
      contacted: carts.filter((cart) => cart.contactedAt).length,
      recovered: recovered.length,
      recoveredValue: Math.round(recovered.reduce((sum, cart) => sum + cart.subtotal, 0) * 100) / 100
    }
  };
}

export type CashbackCustomer = {
  name: string;
  phone: string;
  balance: number;
  nextExpiry: { amount: number; expiresAt: string } | null;
};

/** Saldos de cashback dos clientes e o movimento dos últimos 30 dias. */
export function cashbackSummary(orders: StorefrontOrder[], now = new Date()) {
  const byPhone = new Map<string, StorefrontOrder[]>();
  for (const order of orders) {
    const key = phoneKey(order.customerPhone);
    if (key.length >= 10) byPhone.set(key, [...(byPhone.get(key) ?? []), order]);
  }
  const customers: CashbackCustomer[] = [];
  for (const own of byPhone.values()) {
    const { balance, nextExpiry } = cashbackBalance(own, now);
    if (balance <= 0) continue;
    const latest = [...own].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    customers.push({ name: latest.customerName, phone: latest.customerPhone, balance, nextExpiry });
  }
  customers.sort((a, b) => b.balance - a.balance);
  const since = now.getTime() - 30 * DAY;
  const earned = orders
    .filter(
      (order) =>
        order.status === 'finished' && order.cashbackEarned && Date.parse(order.cashbackEarnedAt ?? '') >= since
    )
    .reduce((sum, order) => sum + (order.cashbackEarned ?? 0), 0);
  const used = orders
    .filter((order) => order.status !== 'cancelled' && order.cashbackUsed && Date.parse(order.createdAt) >= since)
    .reduce((sum, order) => sum + (order.cashbackUsed ?? 0), 0);
  const cents = (value: number) => Math.round(value * 100) / 100;
  return {
    customers: customers.slice(0, 100),
    totals: {
      openBalance: cents(customers.reduce((sum, customer) => sum + customer.balance, 0)),
      customersWithBalance: customers.length,
      earned30d: cents(earned),
      used30d: cents(used)
    }
  };
}
