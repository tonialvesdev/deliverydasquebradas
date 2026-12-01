import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { painelOperacional } from './painelOperacional';

const agora = Date.parse('2026-12-08T12:00:00Z');
const DIA = 86_400_000;
const pedido = (diasAtras: number, total: number, extra: Partial<StorefrontOrder> = {}) =>
  ({
    id: `${diasAtras}-${total}`,
    total,
    status: 'finished',
    createdAt: new Date(agora - diasAtras * DIA).toISOString(),
    ...extra
  }) as StorefrontOrder;

describe('painel operacional', () => {
  it('soma o período e compara com o anterior do mesmo tamanho', () => {
    const pedidos = [
      pedido(1, 100, { marketplace: true }),
      pedido(2, 50),
      pedido(3, 30, { status: 'cancelled' }),
      pedido(4, 60, { review: { rating: 5, createdAt: new Date(agora - DIA).toISOString() } }),
      // período anterior (8 a 14 dias atrás)
      pedido(9, 80),
      pedido(10, 20, { status: 'cancelled' }),
      // fora dos dois períodos
      pedido(20, 999)
    ];
    const painel = painelOperacional(pedidos, 7, agora);
    expect(painel.atual).toMatchObject({
      vendas: 210,
      pedidos: 3,
      ticketMedio: 70,
      valorCancelado: 30,
      cancelados: 1,
      taxaCancelamento: 25,
      nota: 5,
      avaliacoes: 1,
      pedidosPeloApp: 1
    });
    expect(painel.anterior).toMatchObject({ vendas: 80, pedidos: 1, taxaCancelamento: 50, nota: null });
    expect(painel.variacao.vendas).toBe(162.5);
    expect(painel.variacao.taxaCancelamento).toBe(-50);
    expect(painel.variacao.nota).toBeNull();
  });

  it('sem pedidos, tudo zerado e sem variação', () => {
    const painel = painelOperacional([], 30, agora);
    expect(painel.atual).toMatchObject({ vendas: 0, pedidos: 0, ticketMedio: 0, taxaCancelamento: 0, nota: null });
    expect(painel.variacao.vendas).toBeNull();
  });
});
