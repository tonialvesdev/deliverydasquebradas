import { describe, expect, it } from 'vitest';
import { validateOrdersCsv } from './orders';

describe('validação da importação de pedidos CSV', () => {
  it('aceita cabeçalhos em português, valor brasileiro e data local', () => {
    const result = validateOrdersCsv('Data;Valor total;Canal;Cliente\n08/10/2026 20:30;R$ 42,50;iFood;ana', 'b1');
    expect('message' in result).toBe(false);
    if ('message' in result) return;
    expect(result.issues).toEqual([]);
    expect(result.orders[0]).toMatchObject({
      businessId: 'b1',
      total: 42.5,
      channel: 'iFood',
      customerId: 'ana',
      status: 'delivered'
    });
  });
  it('entende valor com ponto decimal e com ponto de milhar', () => {
    const result = validateOrdersCsv(
      'Data;Total\n2026-10-08T20:30:00;42.50\n2026-10-08T20:30:00;1.234,56\n2026-10-08T20:30:00;1.234',
      'b1'
    );
    if ('message' in result) throw new Error(result.message);
    expect(result.orders.map((order) => order.total)).toEqual([42.5, 1234.56, 1234]);
  });
  it('lê DD/MM/AAAA no horário de Brasília e recusa datas que não existem', () => {
    const result = validateOrdersCsv('Data;Total\n09/10/2026 01:15;30\n31/02/2026 12:00;30', 'b1');
    if ('message' in result) throw new Error(result.message);
    // 01:15 em Brasília = 04:15 UTC, qualquer que seja o fuso do servidor.
    expect(result.orders.map((order) => order.createdAt)).toEqual(['2026-10-09T04:15:00.000Z']);
    expect(result.issues.map((issue) => issue.line)).toEqual([3]);
  });
  it('data ISO sem fuso é horário de Brasília; com fuso, vale o que veio', () => {
    const result = validateOrdersCsv(
      'Data;Total\n2026-10-08;30\n2026-10-09T01:15:00;30\n2026-10-09 01:15;30\n2026-10-09T01:15:00Z;30\n2026-10-09T01:15:00+02:00;30',
      'b1'
    );
    if ('message' in result) throw new Error(result.message);
    expect(result.issues).toEqual([]);
    expect(result.orders.map((order) => order.createdAt)).toEqual([
      '2026-10-08T03:00:00.000Z',
      '2026-10-09T04:15:00.000Z',
      '2026-10-09T04:15:00.000Z',
      '2026-10-09T01:15:00.000Z',
      '2026-10-08T23:15:00.000Z'
    ]);
  });
  it('mantém as linhas válidas e informa as inválidas', () => {
    const result = validateOrdersCsv(
      'Data,Total\n2026-10-08T20:30:00,30\ndata errada,20\n2026-10-08T20:30:00,zero',
      'b1'
    );
    expect('message' in result).toBe(false);
    if ('message' in result) return;
    expect(result.orders).toHaveLength(1);
    expect(result.issues.map((issue) => issue.line)).toEqual([3, 4]);
  });
  it('requer as colunas mínimas', () =>
    expect(validateOrdersCsv('Canal;Cliente\niFood;Ana', 'b1')).toEqual(
      expect.objectContaining({ message: expect.stringContaining('Data e Total') })
    ));
});
