import type { Order, SalesPeriodMetrics, SalesPeriodSummary } from '../../src/types';
import { isCompletedOrderStatus, saoPauloDay } from '../../src/utils/orderStatus';

const dayKey = saoPauloDay;

const shiftDay = (day: string, amount: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

const daysBetween = (from: string, to: string) =>
  Math.floor((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

function summarize(orders: Order[], from: string, to: string): SalesPeriodMetrics {
  const selected = orders.filter((order) => {
    const date = dayKey(order.createdAt);
    return date >= from && date <= to && Number.isFinite(order.total) && isCompletedOrderStatus(order.status);
  });
  const revenue = selected.reduce((total, order) => total + order.total, 0);
  return {
    from,
    to,
    revenue: Number(revenue.toFixed(2)),
    orders: selected.length,
    averageTicket: selected.length ? Number((revenue / selected.length).toFixed(2)) : 0
  };
}

export function getSalesPeriodSummary(orders: Order[], from: string, to: string): SalesPeriodSummary {
  const duration = daysBetween(from, to);
  const previousTo = shiftDay(from, -1);
  const previousFrom = shiftDay(previousTo, -(duration - 1));
  return { current: summarize(orders, from, to), previous: summarize(orders, previousFrom, previousTo) };
}
