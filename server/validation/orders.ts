import { randomUUID } from 'node:crypto';
import type { Order } from '../../src/types';

export interface OrderImportIssue {
  line: number;
  message: string;
}
export interface OrderImportValidation {
  orders: Order[];
  issues: OrderImportIssue[];
}

const MAX_ROWS = 5000;
const normalizeHeader = (value: string) =>
  value
    .trim()
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
const HEADER_ALIASES: Record<string, string[]> = {
  createdAt: ['data', 'datadopedido', 'datavenda', 'createdat', 'datahora', 'datetime'],
  total: ['total', 'valor', 'valortotal', 'valordopedido', 'faturamento'],
  customerId: ['cliente', 'clienteid', 'customerid', 'telefone', 'phone'],
  channel: ['canal', 'origem', 'channel'],
  status: ['status', 'situacao'],
  items: ['itens', 'items', 'produto', 'produtos']
};

function parseCsv(csv: string): string[][] {
  const separator = csv.slice(0, csv.search(/[\r\n]/)).includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (character === '"') {
      if (quoted && csv[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (!quoted && character === separator) {
      row.push(cell.trim());
      cell = '';
    } else if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else cell += character;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function findColumn(headers: string[], key: keyof typeof HEADER_ALIASES) {
  return headers.findIndex((header) => HEADER_ALIASES[key].includes(normalizeHeader(header)));
}
/** "R$ 1.234,56", "42,50" e também "42.50" (planilhas exportadas com ponto decimal, que antes viravam 4250). */
function parseAmount(value: string) {
  const raw = value.trim().replace(/R\$\s?/gi, '');
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(raw)
      ? raw.replace(/\./g, '')
      : raw;
  const amount = normalized ? Number(normalized) : Number.NaN;
  return Number.isFinite(amount) ? amount : Number.NaN;
}
function parseDate(value: string) {
  const normalized = value.trim();
  const brazilian = normalized.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (brazilian) {
    const [, day, month, year, hour = '00', minute = '00', second = '00'] = brazilian;
    // Horário de Brasília (UTC-3), e não o do servidor: em UTC um pedido da madrugada cairia no dia anterior.
    const date = new Date(
      Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour) + 3, Number(minute), Number(second))
    );
    if (Number.isNaN(date.getTime())) return null;
    // 31/02 ou 25:00 não existem: o Date "ajustaria" para outro dia em silêncio.
    const local = new Date(date.getTime() - 3 * 3_600_000);
    const exists =
      local.getUTCDate() === Number(day) &&
      local.getUTCMonth() === Number(month) - 1 &&
      local.getUTCHours() === Number(hour) &&
      local.getUTCMinutes() === Number(minute);
    return exists ? date : null;
  }
  // Data ISO sem fuso ("2026-10-08" ou "2026-10-08T20:30:00"): também é horário de Brasília. Sem isto, o dia
  // sozinho seria lido como meia-noite UTC (21h do dia anterior aqui) e a hora, no fuso do servidor.
  const bare = normalized.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?))?$/);
  const date = new Date(bare ? `${bare[1]}T${bare[2] ?? '00:00'}-03:00` : normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function validateOrdersCsv(csv: unknown, businessId: string): OrderImportValidation | { message: string } {
  if (typeof csv !== 'string' || !csv.trim())
    return { message: 'Envie um arquivo CSV com cabeçalho e pelo menos um pedido.' };
  if (csv.length > 1_500_000)
    return { message: 'O arquivo CSV é grande demais. Importe no máximo 5.000 linhas por vez.' };
  const rows = parseCsv(csv.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return { message: 'O CSV precisa ter cabeçalho e pelo menos uma linha de pedido.' };
  if (rows.length - 1 > MAX_ROWS) return { message: 'Importe no máximo 5.000 linhas por vez.' };
  const headers = rows[0];
  const createdAtIndex = findColumn(headers, 'createdAt');
  const totalIndex = findColumn(headers, 'total');
  if (createdAtIndex < 0 || totalIndex < 0)
    return { message: 'O CSV precisa das colunas Data e Total. Também aceitamos Data do pedido, Valor e Valor total.' };
  const customerIdIndex = findColumn(headers, 'customerId');
  const channelIndex = findColumn(headers, 'channel');
  const statusIndex = findColumn(headers, 'status');
  const itemsIndex = findColumn(headers, 'items');
  const orders: Order[] = [];
  const issues: OrderImportIssue[] = [];
  rows.slice(1).forEach((row, index) => {
    const line = index + 2;
    const createdAt = parseDate(row[createdAtIndex] ?? '');
    const total = parseAmount(row[totalIndex] ?? '');
    if (!createdAt) {
      issues.push({ line, message: 'Data inválida. Use DD/MM/AAAA HH:mm ou uma data ISO.' });
      return;
    }
    if (!Number.isFinite(total) || total <= 0) {
      issues.push({ line, message: 'Total inválido. Informe um valor maior que zero.' });
      return;
    }
    orders.push({
      id: randomUUID(),
      businessId,
      customerId: (customerIdIndex >= 0 ? row[customerIdIndex] : '')?.trim() || '',
      total: Number(total.toFixed(2)),
      items:
        (itemsIndex >= 0 ? row[itemsIndex] : '')
          ?.split('|')
          .map((item) => item.trim())
          .filter(Boolean) ?? [],
      channel: (channelIndex >= 0 ? row[channelIndex] : '')?.trim() || 'Não informado',
      status: (statusIndex >= 0 ? row[statusIndex] : '')?.trim().toLowerCase() || 'delivered',
      createdAt: createdAt.toISOString()
    });
  });
  return { orders, issues };
}
