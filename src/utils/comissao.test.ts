import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import {
  comissaoDoPedido,
  fechamentoDoMes,
  fechamentoEmCsv,
  mesDoPedido,
  mesVizinho,
  percentualDaLoja,
  type RegraDeComissao
} from './comissao';

const pedido = (dados: Partial<StorefrontOrder>) =>
  ({
    id: Math.random().toString(36),
    businessId: 'a',
    subtotal: 100,
    total: 108,
    status: 'finished',
    marketplace: true,
    createdAt: '2026-11-10T15:00:00.000Z',
    ...dados
  }) as StorefrontOrder;
const regra = (dados: Partial<RegraDeComissao>): RegraDeComissao => ({
  id: 'a',
  businessId: 'a',
  atualizadoEm: '',
  ...dados
});

describe('comissão do marketplace', () => {
  it('percentual da loja: padrão, próprio ou isento até a data', () => {
    expect(percentualDaLoja(12, undefined, '2026-11-10')).toBe(12);
    expect(percentualDaLoja(12, regra({ percentual: 8 }), '2026-11-10')).toBe(8);
    expect(percentualDaLoja(12, regra({ percentual: 8, isentoAte: '2026-11-30' }), '2026-11-30')).toBe(0);
    expect(percentualDaLoja(12, regra({ percentual: 8, isentoAte: '2026-11-30' }), '2026-12-01')).toBe(8);
  });

  it('o percentual gravado no pedido vale mais que a regra de hoje', () => {
    expect(comissaoDoPedido(pedido({ commissionPercent: 10 }), 12, regra({ percentual: 5 }))).toBe(10);
    // Pedido antigo, sem percentual gravado: usa a regra (com o desconto fora da base).
    expect(comissaoDoPedido(pedido({ discount: 20 }), 12, regra({ percentual: 5 }))).toBe(4);
  });

  it('mês no horário de Brasília e meses vizinhos', () => {
    // 01/12 às 01:00 UTC ainda é 30/11 em Brasília.
    expect(mesDoPedido('2026-12-01T01:00:00.000Z')).toBe('2026-11');
    expect(mesVizinho('2026-12', 1)).toBe('2027-01');
    expect(mesVizinho('2026-01', -1)).toBe('2025-12');
  });

  it('fechamento do mês: por loja, sem cancelados nem pedidos de fora do app, com a situação guardada', () => {
    const pedidos = [
      pedido({ commissionPercent: 12 }),
      pedido({ commissionPercent: 12, total: 58, subtotal: 50 }),
      pedido({ status: 'cancelled' }),
      pedido({ marketplace: false }),
      pedido({ createdAt: '2026-10-31T12:00:00.000Z' }),
      pedido({ businessId: 'b', commissionPercent: 0 })
    ];
    const linhas = fechamentoDoMes(
      '2026-11',
      pedidos,
      new Map([
        ['a', 'Burguer do Zé'],
        ['b', 'Loja Nova']
      ]),
      12,
      new Map(),
      [{ id: 'a:2026-11', businessId: 'a', mes: '2026-11', situacao: 'pago', pagoEm: '2026-12-05T10:00:00.000Z' }]
    );
    expect(linhas).toEqual([
      {
        businessId: 'a',
        nome: 'Burguer do Zé',
        pedidos: 2,
        vendas: 166,
        comissao: 18,
        situacao: 'pago',
        pagoEm: '2026-12-05T10:00:00.000Z'
      },
      { businessId: 'b', nome: 'Loja Nova', pedidos: 1, vendas: 108, comissao: 0, situacao: 'aberto' }
    ]);
    const csv = fechamentoEmCsv('2026-11', linhas);
    expect(csv).toContain('"Burguer do Zé";2;166,00;18,00;Pago');
  });
});
