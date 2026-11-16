import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { cashSummary, parseAmount, type CashSession } from './caixa';

const sessao = (parcial: Partial<CashSession> = {}): CashSession => ({
  id: 's',
  businessId: 'b',
  openedAt: '2026-10-25T11:00:00.000Z',
  openedBy: 'Ana',
  openingAmount: 100,
  movements: [],
  ...parcial
});
const pedido = (
  payment: StorefrontOrder['payment'],
  total: number,
  createdAt: string,
  parcial: Partial<StorefrontOrder> = {}
) =>
  ({
    id: Math.random().toString(),
    businessId: 'b',
    payment,
    total,
    createdAt,
    status: 'finished',
    ...parcial
  }) as StorefrontOrder;

describe('controle de caixa', () => {
  it('soma as vendas da sessão por forma de pagamento', () => {
    const resumo = cashSummary(
      sessao({
        movements: [
          { id: '1', type: 'withdrawal', amount: 50, note: 'Depósito no banco', at: '', by: 'Ana' },
          { id: '2', type: 'deposit', amount: 20, note: 'Troco', at: '', by: 'Ana' }
        ]
      }),
      [
        pedido('cash', 40, '2026-10-25T12:00:00.000Z'),
        pedido('cash', 25.5, '2026-10-25T13:00:00.000Z'),
        pedido('card', 80, '2026-10-25T13:30:00.000Z'),
        pedido('pix', 60, '2026-10-25T14:00:00.000Z'),
        pedido('cash', 999, '2026-10-25T10:00:00.000Z'), // antes de abrir
        pedido('cash', 999, '2026-10-25T12:30:00.000Z', { status: 'cancelled' }),
        pedido('pix', 999, '2026-10-25T12:30:00.000Z', { businessId: 'outra' }),
        pedido('pix', 0, '2026-10-25T12:40:00.000Z', { totalPending: true })
      ],
      new Date('2026-10-25T15:00:00.000Z')
    );
    expect(resumo.byPayment.cash).toEqual({ count: 2, total: 65.5 });
    expect(resumo.byPayment.card).toEqual({ count: 1, total: 80 });
    expect(resumo.byPayment.pix).toEqual({ count: 1, total: 60 });
    expect(resumo.byPayment.pending.count).toBe(1);
    expect(resumo).toMatchObject({
      orders: 5,
      total: 205.5,
      withdrawals: 50,
      deposits: 20,
      expectedCash: 100 + 65.5 + 20 - 50,
      difference: undefined
    });
  });

  it('fechado: só conta até o fechamento e mostra sobra ou falta', () => {
    const fechada = sessao({ closedAt: '2026-10-25T13:00:00.000Z', countedCash: 130 });
    const resumo = cashSummary(fechada, [
      pedido('cash', 40, '2026-10-25T12:00:00.000Z'),
      pedido('cash', 30, '2026-10-25T14:00:00.000Z')
    ]);
    expect(resumo.expectedCash).toBe(140);
    expect(resumo.difference).toBe(-10);
  });

  it('lê valores digitados em reais', () => {
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('50')).toBe(50);
    expect(parseAmount('1.234')).toBe(1234);
    expect(parseAmount('12.345')).toBe(12345);
    expect(parseAmount('12.50')).toBe(12.5);
    expect(parseAmount('50,5')).toBe(50.5);
    expect(parseAmount('R$ 20,00')).toBe(20);
    expect(parseAmount(12.345)).toBe(12.35);
    expect(parseAmount('abc')).toBeNaN();
    expect(parseAmount('-5')).toBeNaN();
    expect(parseAmount(-1)).toBeNaN();
  });
});
