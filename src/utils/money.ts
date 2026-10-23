/**
 * Lê um valor em reais escrito por uma pessoa: "1.299,90", "1299,90", "49,9",
 * "1299.90" ou "1.299". Devolve 0 quando não há número reconhecível.
 *
 * Com vírgula, ela é o separador decimal e os pontos são milhar. Sem vírgula,
 * um ponto seguido de exatamente três dígitos é milhar ("1.299"); senão é decimal.
 */
export function parseBrl(value: string): number {
  const raw = value.replace(/[^\d.,]/g, '');
  if (!/\d/.test(raw)) return 0;
  let normalized: string;
  if (raw.includes(',')) normalized = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) normalized = raw.replace(/\./g, '');
  else normalized = raw;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

/** Primeiro valor precedido de "R$" num texto livre (mensagem do WhatsApp), ou 0. */
export function findBrlAmount(text: string): number {
  const match = text.match(/R\$\s*(\d[\d.]*(?:,\d{1,2})?)/i);
  return match ? parseBrl(match[1]) : 0;
}
