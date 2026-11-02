/**
 * Situações de pedido que contam como venda concluída nos relatórios e no diagnóstico.
 * "finished" é a do PDV e do cardápio digital; as outras vêm de planilhas importadas.
 */
const COMPLETED = new Set(['finished', 'delivered', 'entregue', 'completed', 'concluido', 'concluído', 'finalizado']);

/** Sem situação informada (planilhas antigas), o pedido conta como concluído. */
export const isCompletedOrderStatus = (status: unknown) =>
  !status || COMPLETED.has(String(status).trim().toLowerCase());

const saoPauloFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/** Dia (AAAA-MM-DD) no horário de Brasília: um pedido das 22h continua no mesmo dia, e não no seguinte (UTC). */
export function saoPauloDay(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(saoPauloFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
