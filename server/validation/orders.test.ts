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
