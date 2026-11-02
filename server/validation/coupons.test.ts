import { describe, expect, it } from 'vitest';
import { parseCoupon } from './coupons';

describe('cadastro de cupom', () => {
  it('normaliza o código e aceita os três tipos', () => {
    expect(parseCoupon({ code: 'bem vindo', kind: 'percent', value: 10 })).toEqual({
      value: {
        code: 'BEMVINDO',
        kind: 'percent',
        value: 10,
        minimumOrder: 0,
        maxUses: undefined,
        onePerCustomer: false,
        active: true,
        expiresOn: undefined
      }
    });
    expect(
      parseCoupon({
        code: 'DEZ',
        kind: 'fixed',
        value: 10,
        minimumOrder: 50,
        maxUses: 100,
        onePerCustomer: true,
        expiresOn: '2026-12-31'
      })
    ).toMatchObject({ value: { maxUses: 100, onePerCustomer: true, expiresOn: '2026-12-31' } });
    expect(parseCoupon({ code: 'FRETE', kind: 'free_delivery', value: 999 })).toMatchObject({ value: { value: 0 } });
  });

  it('recusa código curto, tipo desconhecido, valores fora do limite e data inválida', () => {
    expect(parseCoupon({ code: 'AB', kind: 'percent', value: 10 })).toHaveProperty('error');
    expect(parseCoupon({ code: 'ABC', kind: 'brinde', value: 10 })).toHaveProperty('error');
    expect(parseCoupon({ code: 'ABC', kind: 'percent', value: 120 })).toHaveProperty('error');
    expect(parseCoupon({ code: 'ABC', kind: 'fixed', value: 0 })).toHaveProperty('error');
    expect(parseCoupon({ code: 'ABC', kind: 'fixed', value: 5, maxUses: 1.5 })).toHaveProperty('error');
    expect(parseCoupon({ code: 'ABC', kind: 'fixed', value: 5, expiresOn: '31/12/2026' })).toHaveProperty('error');
  });
});
