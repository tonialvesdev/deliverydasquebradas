import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { HISTORICO_LIMITE, historicoDePedidos, periodoDoHistorico } from './historicoPedidos';

let numero = 1000;
const pedido = (extra: Partial<StorefrontOrder> = {}) =>
  ({
    id: `p${++numero}`,
    orderNumber: numero,
    customerName: 'Ana Souza',
    customerPhone: '21988887777',
    fulfillment: 'delivery',
    status: 'finished',
    total: 50,
    createdAt: '2026-12-01T15:00:00.000Z',
    ...extra
  }) as StorefrontOrder;

describe('período do histórico', () => {
  it('conta os dias no horário de Brasília, inclusive o último', () => {
    const periodo = periodoDoHistorico('2026-12-01', '2026-12-01');
    if ('erro' in periodo) throw new Error(periodo.erro);
    expect(new Date(periodo.inicio).toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(new Date(periodo.fim).toISOString()).toBe('2026-12-02T03:00:00.000Z');
  });

  it('recusa datas inválidas, invertidas ou períodos longos demais', () => {
    expect(periodoDoHistorico('ontem', '2026-12-01')).toHaveProperty('erro');
    expect(periodoDoHistorico('2026-12-02', '2026-12-01')).toHaveProperty('erro');
    expect(periodoDoHistorico('2026-01-01', '2026-12-01')).toHaveProperty('erro');
  });
});

describe('histórico de pedidos', () => {
  const pedidos = [
    pedido({ orderNumber: 2001, createdAt: '2026-12-01T23:30:00.000Z', total: 40 }), // 20:30 de 01/12 em Brasília
    pedido({ orderNumber: 2002, createdAt: '2026-12-02T02:30:00.000Z', total: 60 }), // 23:30 de 01/12 em Brasília
    pedido({ orderNumber: 2003, createdAt: '2026-12-02T04:00:00.000Z', total: 70 }), // já é 02/12
    pedido({ orderNumber: 2004, status: 'cancelled', total: 30, customerName: 'Bruno Lima' }),
    pedido({ orderNumber: 2005, fulfillment: 'pickup', total: 25, customerPhone: '11977776666' })
  ];

  it('pega o dia de Brasília: o pedido das 23:30 entra; o da madrugada seguinte não', () => {
    const resultado = historicoDePedidos(pedidos, { de: '2026-12-01', ate: '2026-12-01' });
    if ('erro' in resultado) throw new Error(resultado.erro);
    expect(resultado.pedidos.map((item) => item.orderNumber)).toEqual([2002, 2001, 2005, 2004]);
  });

  it('o total não conta os cancelados, que aparecem à parte', () => {
    const resultado = historicoDePedidos(pedidos, { de: '2026-12-01', ate: '2026-12-01' });
    if ('erro' in resultado) throw new Error(resultado.erro);
    expect(resultado.total).toEqual({ pedidos: 3, vendas: 125, cancelados: 1, ticketMedio: 41.67 });
  });

  it('filtra por situação, tipo e busca (número, nome ou telefone)', () => {
    const filtrar = (extra: object) => {
      const resultado = historicoDePedidos(pedidos, { de: '2026-12-01', ate: '2026-12-02', ...extra });
      if ('erro' in resultado) throw new Error(resultado.erro);
      return resultado.pedidos.map((item) => item.orderNumber);
    };
    expect(filtrar({ situacao: 'cancelados' })).toEqual([2004]);
    expect(filtrar({ tipo: 'pickup' })).toEqual([2005]);
    expect(filtrar({ busca: '#2003' })).toEqual([2003]);
    expect(filtrar({ busca: 'bruno' })).toEqual([2004]);
    expect(filtrar({ busca: '97777' })).toEqual([2005]);
  });

  it('corta a lista no limite e avisa', () => {
    const muitos = Array.from({ length: HISTORICO_LIMITE + 3 }, () => pedido());
    const resultado = historicoDePedidos(muitos, { de: '2026-12-01', ate: '2026-12-01' });
    if ('erro' in resultado) throw new Error(resultado.erro);
    expect(resultado.pedidos).toHaveLength(HISTORICO_LIMITE);
    expect(resultado.cortado).toBe(true);
    expect(resultado.total.pedidos).toBe(HISTORICO_LIMITE + 3);
  });
});
