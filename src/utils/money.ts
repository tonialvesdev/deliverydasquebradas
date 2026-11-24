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

/**
 * Preço digitado num campo de formulário: aceita "R$ 12,50", "1.234,50", "44.90" e vazio (zero).
 * Diferente de `parseBrl`, texto que não é número vira NaN, para o formulário avisar "preço inválido".
 * Só com vírgula o ponto é milhar (a mesma regra da edição rápida de preço na lista).
 */
export function parsePriceInput(value: string): number {
  const raw = value.trim().replace(/^R\$\s*/i, '');
  if (!raw) return 0;
  return Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
}
