import type { StorefrontOrder } from '../types';

/**
 * Controle de caixa: abertura com troco, vendas do período por forma de pagamento,
 * sangrias e reforços, e o fechamento com o dinheiro contado.
 */

export type CashMovement = {
  id: string;
  type: 'withdrawal' | 'deposit';
  amount: number;
  note: string;
  at: string;
  by: string;
};

export interface CashSession {
  id: string;
  businessId: string;
  openedAt: string;
  openedBy: string;
  openingAmount: number;
  movements: CashMovement[];
  closedAt?: string;
  closedBy?: string;
  /** Dinheiro contado na gaveta ao fechar. */
  countedCash?: number;
  closingNote?: string;
}

const cents = (value: number) => Math.round(value * 100) / 100;

export type PaymentKey = 'cash' | 'card' | 'pix' | 'pending';
export const PAYMENT_NAMES: Record<PaymentKey, string> = {
  cash: 'Dinheiro',
  card: 'Cartão',
  pix: 'Pix',
  pending: 'Valor a confirmar'
};

export type CashSummary = {
  orders: number;
  total: number;
  byPayment: Record<PaymentKey, { count: number; total: number }>;
  withdrawals: number;
  deposits: number;
  /** Dinheiro que deveria estar na gaveta: troco + vendas em dinheiro + reforços − sangrias. */
  expectedCash: number;
  /** Contado − esperado (positivo = sobra, negativo = falta). Só depois de fechar. */
  difference?: number;
};

/** Pedidos que contam no caixa: feitos durante a sessão, não cancelados. */
export function sessionOrders(session: CashSession, orders: StorefrontOrder[], now = new Date()) {
  const end = session.closedAt ?? now.toISOString();
  return orders.filter(
    (order) =>
      order.businessId === session.businessId &&
      order.status !== 'cancelled' &&
      order.createdAt >= session.openedAt &&
      order.createdAt <= end
  );
}

export function cashSummary(session: CashSession, orders: StorefrontOrder[], now = new Date()): CashSummary {
  const byPayment: CashSummary['byPayment'] = {
    cash: { count: 0, total: 0 },
    card: { count: 0, total: 0 },
    pix: { count: 0, total: 0 },
    pending: { count: 0, total: 0 }
  };
  const list = sessionOrders(session, orders, now);
  for (const order of list) {
    const key: PaymentKey = order.totalPending ? 'pending' : order.payment;
    byPayment[key].count += 1;
    byPayment[key].total = cents(byPayment[key].total + (order.totalPending ? 0 : order.total));
  }
  const withdrawals = cents(
    session.movements.filter((item) => item.type === 'withdrawal').reduce((sum, item) => sum + item.amount, 0)
  );
  const deposits = cents(
    session.movements.filter((item) => item.type === 'deposit').reduce((sum, item) => sum + item.amount, 0)
  );
  const expectedCash = cents(session.openingAmount + byPayment.cash.total + deposits - withdrawals);
  return {
    orders: list.length,
    total: cents(byPayment.cash.total + byPayment.card.total + byPayment.pix.total),
    byPayment,
    withdrawals,
    deposits,
    expectedCash,
    difference: session.countedCash === undefined ? undefined : cents(session.countedCash - expectedCash)
  };
}

/** Valor em reais digitado ("1.234,56", "50", "50,5"): número com 2 casas, ou NaN. */
export function parseAmount(value: unknown) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 && value <= 1_000_000 ? cents(value) : NaN;
  const text = String(value ?? '')
    .trim()
    .replace(/\s|R\$/g, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([,.]\d{1,2})?$/.test(text)) return NaN;
  // Com vírgula, o ponto é sempre de milhar; sem vírgula, "1.234" também é mil duzentos e trinta e quatro
  // (e não 1,23), enquanto "12.5" e "12.50" continuam com o ponto como decimal.
  const normalized = text.includes(',')
    ? text.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(text)
      ? text.replace(/\./g, '')
      : text;
  const parsed = Number(normalized);
  return parsed <= 1_000_000 ? cents(parsed) : NaN;
}
