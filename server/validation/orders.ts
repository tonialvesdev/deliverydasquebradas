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
function parseAmount(value: string) {
  const amount = Number(
    value
      .trim()
      .replace(/R\$\s?/gi, '')
      .replace(/\./g, '')
      .replace(',', '.')
  );
  return Number.isFinite(amount) ? amount : Number.NaN;
}
function parseDate(value: string) {
  const normalized = value.trim();
  const brazilian = normalized.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (brazilian) {
    const [, day, month, year, hour = '00', minute = '00', second = '00'] = brazilian;
    const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(normalized);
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
