import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { compareWithPeers, median, storeMetrics, type StoreMetrics } from './benchmark';

const agora = Date.parse('2026-11-15T12:00:00Z');
const loja = (businessId: string, values: StoreMetrics['values'], parcial: Partial<StoreMetrics> = {}) =>
  ({ businessId, segment: 'Pizzaria', state: 'RJ', orders: 100, values, ...parcial }) as StoreMetrics;

describe('comparação com o mercado', () => {
  it('números da loja: ticket, pedidos por dia, cancelamento, nota (5+ avaliações) e recompra', () => {
    const pedido = (telefone: string, parcial: Partial<StorefrontOrder> = {}) =>
      ({
        customerPhone: telefone,
        total: 50,
        status: 'finished',
        createdAt: new Date(agora - 86_400_000).toISOString(),
        ...parcial
      }) as StorefrontOrder;
    const pedidos = [
      pedido('21988880001', { review: { rating: 5, createdAt: '' } }),
      pedido('21988880001', { review: { rating: 4, createdAt: '' } }),
      pedido('21988880002', { total: 80 }),
      pedido('21988880003', { status: 'cancelled' }),
      pedido('21988880004', { createdAt: new Date(agora - 40 * 86_400_000).toISOString() }) // fora dos 30 dias
    ];
    const numeros = storeMetrics({ businessId: 'b', segment: 'Pizzaria', state: 'RJ' }, pedidos, agora);
    expect(numeros.orders).toBe(3);
    expect(numeros.values).toEqual({
      ticket: 60,
      ordersPerDay: 0.1,
      cancelRate: 25,
      rating: undefined,
      repeatRate: 50
    });
  });

  it('mediana', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeUndefined();
  });

  it('usa o grupo mais específico com 5+ lojas ativas e mostra só a mediana', () => {
    const minha = loja('eu', { ticket: 45, cancelRate: 8 });
    const rj = [50, 52, 55, 60, 70].map((ticket, i) => loja(`rj${i}`, { ticket, cancelRate: 4 }));
    const comparacao = compareWithPeers(minha, [minha, ...rj, loja('sp', { ticket: 10 }, { state: 'SP' })]);
    expect(comparacao).toMatchObject({ group: 'Pizzaria em RJ', peers: 5 });
    expect(comparacao!.metrics).toEqual([
      { id: 'ticket', own: 45, median: 55, diffPercent: -18, better: false },
      { id: 'cancelRate', own: 8, median: 4, diffPercent: 100, better: false }
    ]);
  });

  it('grupo pequeno no estado: passa para o segmento no país; ninguém suficiente: sem comparação', () => {
    const minha = loja('eu', { ticket: 45 });
    const outras = [
      loja('a', { ticket: 40 }),
      loja('b', { ticket: 40 }, { state: 'SP' }),
      loja('c', { ticket: 40 }, { state: 'MG' }),
      loja('d', { ticket: 40 }, { state: 'BA' }),
      loja('e', { ticket: 40 }, { state: 'PR' })
    ];
    expect(compareWithPeers(minha, outras)?.group).toBe('Pizzaria no Brasil');
    // Lojas com poucos pedidos não contam.
    const poucas = outras.map((store) => ({ ...store, orders: 3 }));
    expect(compareWithPeers(minha, poucas)).toBeNull();
  });
});
