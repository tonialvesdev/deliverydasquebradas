import type { Order, SalesPeriodMetrics, SalesPeriodSummary } from '../../src/types';

const validStatuses = new Set(['delivered', 'entregue', 'completed', 'concluido', 'concluído']);
const dayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });

const dayKey = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const shiftDay = (day: string, amount: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

const daysBetween = (from: string, to: string) => Math.floor((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

function summarize(orders: Order[], from: string, to: string): SalesPeriodMetrics {
  const selected = orders.filter((order) => {
    const date = dayKey(order.createdAt);
    const status = String(order.status || '').toLowerCase();
    return date >= from && date <= to && Number.isFinite(order.total) && (!status || validStatuses.has(status));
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
