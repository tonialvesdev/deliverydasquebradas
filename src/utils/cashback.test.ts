import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { cashbackBalance, cashbackEarning, cashbackToUse, type CashbackConfig } from './cashback';

const config: CashbackConfig = { enabled: true, percent: 10, minimumOrder: 30, validityDays: 30 };
const hoje = new Date('2026-10-23T12:00:00Z');
const dia = (n: number) => new Date(hoje.getTime() + n * 86_400_000).toISOString();

const pedido = (parcial: Partial<StorefrontOrder>): StorefrontOrder => ({
  id: Math.random().toString(36),
  publicToken: 't',
  businessId: 'b',
  orderNumber: 1,
  customerName: 'Ana',
  customerPhone: '21988881111',
  fulfillment: 'delivery',
  items: [],
  subtotal: 100,
  deliveryFee: 8,
  total: 108,
  payment: 'pix',
  status: 'finished',
  createdAt: dia(-10),
  updatedAt: '',
  ...parcial
});
const ganho = (valor: number, ganhoEm: number, venceEm: number, parcial: Partial<StorefrontOrder> = {}) =>
  pedido({
    cashbackEarned: valor,
    cashbackEarnedAt: dia(ganhoEm),
    cashbackExpiresAt: dia(venceEm),
    createdAt: dia(ganhoEm),
    ...parcial
  });

describe('cashback ganho', () => {
  it('calcula o percentual sobre os produtos, sem cupom e sem o próprio cashback usado', () => {
    expect(cashbackEarning({ subtotal: 100, discount: 20, cashbackUsed: 10 }, config, hoje)).toMatchObject({
      amount: 7,
      expiresAt: dia(30)
    });
  });

  it('cupom de entrega grátis não diminui a base', () => {
    expect(cashbackEarning({ subtotal: 100, discount: 8, discountKind: 'free_delivery' }, config, hoje)?.amount).toBe(
      10
    );
  });

  it('não gera abaixo do mínimo, desligado ou com valor a confirmar', () => {
    expect(cashbackEarning({ subtotal: 25 }, config, hoje)).toBeNull();
    expect(cashbackEarning({ subtotal: 100 }, { ...config, enabled: false }, hoje)).toBeNull();
    expect(cashbackEarning({ subtotal: 100, totalPending: true }, config, hoje)).toBeNull();
  });
});

describe('saldo', () => {
  it('soma créditos válidos e desconta usos, gastando primeiro o que vence antes', () => {
    const saldo = cashbackBalance(
      [ganho(10, -20, 10), ganho(5, -5, 25), pedido({ cashbackUsed: 12, createdAt: dia(-2), status: 'preparing' })],
      hoje
    );
    // Uso de 12: 10 do crédito que vence antes + 2 do outro → sobram 3.
    expect(saldo).toEqual({ balance: 3, nextExpiry: { amount: 3, expiresAt: dia(25) } });
  });

  it('crédito vencido não conta, e uso de pedido cancelado devolve o saldo', () => {
    expect(cashbackBalance([ganho(10, -40, -10)], hoje).balance).toBe(0);
    expect(
      cashbackBalance([ganho(10, -5, 25), pedido({ cashbackUsed: 10, createdAt: dia(-1), status: 'cancelled' })], hoje)
        .balance
    ).toBe(10);
  });

  it('pedido que deixou de estar concluído perde o crédito', () => {
    expect(cashbackBalance([ganho(10, -5, 25, { status: 'delivery' })], hoje).balance).toBe(0);
  });

  it('o uso fica limitado ao valor dos produtos depois do cupom', () => {
    expect(cashbackToUse(50, { subtotal: 40, discount: 10 })).toBe(30);
    expect(cashbackToUse(5, { subtotal: 40, discount: 10 })).toBe(5);
    expect(cashbackToUse(50, { subtotal: 40, discount: 8, discountKind: 'free_delivery' })).toBe(40);
  });
});
