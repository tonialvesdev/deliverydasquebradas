import { describe, expect, it } from 'vitest';
import type { Coupon } from '../types';
import { couponDiscount, couponProblem, describeCoupon, normalizeCouponCode } from './coupons';

const cupom = (parcial: Partial<Coupon> = {}): Coupon => ({
  id: 'c1',
  businessId: 'b',
  code: 'BEMVINDO',
  kind: 'percent',
  value: 10,
  minimumOrder: 0,
  onePerCustomer: false,
  active: true,
  createdAt: '',
  updatedAt: '',
  ...parcial
});
const contexto = {
  subtotal: 100,
  fulfillment: 'delivery' as const,
  now: new Date(2026, 9, 23, 20, 0),
  uses: 0,
  customerUses: 0
};

describe('cupons', () => {
  it('normaliza o código digitado pelo cliente', () => {
    expect(normalizeCouponCode('  bem-vindo 10 ')).toBe('BEMVINDO10');
    expect(normalizeCouponCode('pão')).toBe('PAO');
  });

  it('calcula o desconto sem passar do que pode abater', () => {
    expect(couponDiscount(cupom({ kind: 'percent', value: 15 }), 80, 8)).toBe(12);
    expect(couponDiscount(cupom({ kind: 'fixed', value: 20 }), 15, 8)).toBe(15);
    expect(couponDiscount(cupom({ kind: 'free_delivery' }), 80, 7.5)).toBe(7.5);
    expect(couponDiscount(cupom({ kind: 'percent', value: 33.333 }), 10, 0)).toBe(3.33);
  });

  it('descreve o benefício para o cliente', () => {
    expect(describeCoupon(cupom({ kind: 'free_delivery', minimumOrder: 50 }))).toMatch(
      /^Entrega grátis em pedidos a partir de R\$\s?50,00$/
    );
    expect(describeCoupon(cupom({ kind: 'fixed', value: 5 }))).toMatch(/^R\$\s?5,00 de desconto$/);
  });

  it('a validade segue o dia de Brasília, e não o do servidor (UTC)', () => {
    // 22:30 do dia 23 em São Paulo já é dia 24 em UTC: o cupom que vence no dia 23 ainda vale.
    const noite = { ...contexto, now: new Date('2026-10-24T01:30:00Z') };
    expect(couponProblem(cupom({ expiresOn: '2026-10-23' }), noite)).toBeNull();
    expect(
      couponProblem(cupom({ expiresOn: '2026-10-23' }), { ...contexto, now: new Date('2026-10-24T03:30:00Z') })
    ).toMatch(/expirou/);
  });

  it('aceita um cupom válido', () => {
    expect(couponProblem(cupom(), contexto)).toBeNull();
    expect(couponProblem(cupom({ expiresOn: '2026-10-23' }), contexto)).toBeNull();
  });

  it('recusa cupom inativo, vencido, esgotado, repetido, abaixo do mínimo ou entrega grátis na retirada', () => {
    expect(couponProblem(cupom({ active: false }), contexto)).toMatch(/não está mais ativo/);
    expect(couponProblem(cupom({ expiresOn: '2026-10-22' }), contexto)).toMatch(/expirou/);
    expect(couponProblem(cupom({ maxUses: 3 }), { ...contexto, uses: 3 })).toMatch(/limite de usos/);
    expect(couponProblem(cupom({ onePerCustomer: true }), { ...contexto, customerUses: 1 })).toMatch(/já usou/);
    expect(couponProblem(cupom({ minimumOrder: 120 }), contexto)).toMatch(/a partir de/);
    expect(couponProblem(cupom({ kind: 'free_delivery' }), { ...contexto, fulfillment: 'pickup' })).toMatch(
      /só para entrega/
    );
  });
});
