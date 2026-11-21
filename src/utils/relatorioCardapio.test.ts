import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { bestSellers, computeMenuReport, saoPauloDay } from './relatorioCardapio';

const produtos = [
  { id: 'pizza', name: 'Pizza Grande', category: 'Pizzas' },
  { id: 'xbacon', name: 'X-Bacon', category: 'Lanches' },
  { id: 'temaki', name: 'Temaki', category: 'Temakis' },
  { id: 'suco', name: 'Suco', category: 'Bebidas' },
  { id: 'feijoada', name: 'Feijoada', category: 'Prato do dia' }
];
const pedido = (itens: [string, number, number][], status: StorefrontOrder['status'] = 'finished') =>
  ({
    status,
    items: itens.map(([productId, quantity, total]) => ({ productId, name: productId, quantity, unitPrice: 0, total }))
  }) as Pick<StorefrontOrder, 'items' | 'status' | 'totalPending'>;

describe('relatório do cardápio', () => {
  it('junta aberturas, adições e pedidos, e aponta o que olhar', () => {
    const linhas = computeMenuReport(
      produtos,
      [
        { views: { pizza: 20, xbacon: 25, temaki: 4, suco: 3 }, adds: { pizza: 8, xbacon: 2 } },
        { views: { pizza: 10 }, adds: { pizza: 4 } }
      ],
      [
        pedido([
          ['pizza', 2, 98],
          ['suco', 1, 9]
        ]),
        pedido([['pizza', 1, 49]]),
        pedido([['temaki', 1, 30]]),
        pedido([['xbacon', 1, 30]], 'cancelled')
      ]
    );
    const por = Object.fromEntries(linhas.map((linha) => [linha.productId, linha]));
    expect(por.pizza).toMatchObject({ views: 30, adds: 12, orders: 2, quantity: 3, revenue: 147, tag: 'campeao' });
    // 25 aberturas e nenhum pedido (o cancelado não conta): abrem e não pedem.
    expect(por.xbacon).toMatchObject({ views: 25, orders: 0, conversion: 0, tag: 'abre-e-nao-pede' });
    // Com 62 aberturas no total, produto que ninguém abriu e não vendeu chama atenção.
    expect(por.feijoada).toMatchObject({ views: 0, tag: 'ninguem-abre' });
    expect(linhas[0].productId).toBe('pizza');
  });

  it('sem contagem e sem pedidos, tudo fica "sem dados"', () => {
    const linhas = computeMenuReport(produtos, [], []);
    expect(linhas.every((linha) => linha.tag === 'sem-dados')).toBe(true);
  });

  it('o dia é o de São Paulo', () => {
    expect(saoPauloDay(new Date('2026-11-22T02:30:00Z'))).toBe('2026-11-21');
  });
});

describe('mais pedidos', () => {
  const pedidos = [
    pedido([
      ['pizza', 3, 0],
      ['suco', 1, 0]
    ]),
    pedido([
      ['xbacon', 2, 0],
      ['suco', 5, 0]
    ]),
    pedido([['temaki', 9, 0]], 'cancelled')
  ];

  it('ordena por unidades vendidas, só entre os que estão à venda', () => {
    expect(bestSellers(pedidos, ['pizza', 'xbacon', 'suco', 'temaki'])).toEqual(['suco', 'pizza', 'xbacon']);
    // Com menos de 3 produtos vendidos (o suco saiu do cardápio), não mostra nada.
    expect(bestSellers(pedidos, ['pizza', 'xbacon'])).toEqual([]);
  });
});
