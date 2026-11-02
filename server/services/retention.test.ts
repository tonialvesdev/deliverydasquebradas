import { describe, expect, it } from 'vitest';
import type { AbandonedCheckout, StorefrontOrder } from '../../src/types';
import { cashbackSummary, recoverySummary } from './retention';

const agora = new Date('2026-10-23T20:00:00Z');
const minutosAtras = (min: number) => new Date(agora.getTime() - min * 60_000).toISOString();

const checkout = (
  id: string,
  telefone: string,
  parado: number,
  parcial: Partial<AbandonedCheckout> = {}
): AbandonedCheckout => ({
  id,
  businessId: 'b',
  checkoutId: `chk-${id}`,
  customerName: id,
  customerPhone: telefone,
  items: [{ productId: 'p', name: 'Pizza', quantity: 1, unitPrice: 50 }],
  subtotal: 50,
  fulfillment: 'delivery',
  status: 'open',
  createdAt: minutosAtras(parado + 5),
  updatedAt: minutosAtras(parado),
  ...parcial
});
const pedido = (telefone: string, minutos: number, parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id: Math.random().toString(36),
  publicToken: 't',
  businessId: 'b',
  orderNumber: 2050,
  customerName: 'X',
  customerPhone: telefone,
  fulfillment: 'delivery',
  items: [],
  subtotal: 50,
  deliveryFee: 0,
  total: 50,
  payment: 'pix',
  status: 'preparing',
  createdAt: minutosAtras(minutos),
  updatedAt: '',
  ...parcial
});

describe('recuperador de vendas', () => {
  it('separa abandonados, em andamento, recuperados e pedidos normais', () => {
    const resumo = recoverySummary(
      [
        checkout('abandonou', '21988880001', 60),
        checkout('preenchendo', '21988880002', 3),
        checkout('recuperado', '21988880003', 90, { status: 'contacted', contactedAt: minutosAtras(80) }),
        checkout('pediu-normal', '21988880004', 30),
        checkout('descartado', '21988880005', 200, { status: 'dismissed' })
      ],
      [pedido('5521988880003', 10), pedido('21988880004', 28), pedido('21988880001', 30, { status: 'cancelled' })],
      agora
    );
    expect(resumo.inProgress).toBe(1);
    expect(resumo.carts.map((cart) => [cart.id, cart.status])).toEqual([
      ['abandonou', 'open'],
      ['recuperado', 'converted'],
      ['descartado', 'dismissed']
    ]);
    expect(resumo.carts.find((cart) => cart.id === 'recuperado')?.convertedOrderNumber).toBe(2050);
    expect(resumo.stats).toEqual({ abandoned: 3, contacted: 1, recovered: 1, recoveredValue: 50 });
  });
});

describe('resumo do cashback', () => {
  it('lista os saldos e soma o movimento dos últimos 30 dias', () => {
    const dia = (n: number) => new Date(agora.getTime() + n * 86_400_000).toISOString();
    const resumo = cashbackSummary(
      [
        pedido('21988880001', 0, {
          customerName: 'Ana',
          status: 'finished',
          cashbackEarned: 8,
          cashbackEarnedAt: dia(-5),
          cashbackExpiresAt: dia(55),
          createdAt: dia(-5)
        }),
        pedido('5521988880001', 0, { customerName: 'Ana Souza', cashbackUsed: 3, createdAt: dia(-1) }),
        pedido('21988880002', 0, {
          customerName: 'Bia',
          status: 'finished',
          cashbackEarned: 4,
          cashbackEarnedAt: dia(-70),
          cashbackExpiresAt: dia(-10),
          createdAt: dia(-70)
        })
      ],
      agora
    );
    expect(resumo.customers).toEqual([
      { name: 'Ana Souza', phone: '5521988880001', balance: 5, nextExpiry: { amount: 5, expiresAt: dia(55) } }
    ]);
    expect(resumo.totals).toEqual({ openBalance: 5, customersWithBalance: 1, earned30d: 8, used30d: 3 });
  });
});
