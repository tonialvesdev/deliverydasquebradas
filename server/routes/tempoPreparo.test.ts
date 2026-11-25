import { describe, expect, it } from 'vitest';
import { sanitizePrepTimes } from './storefront';

describe('tempo de preparo da loja', () => {
  it('guarda minutos inteiros de 5 a 180, com o mínimo nunca acima do máximo', () => {
    expect(sanitizePrepTimes({ counterMin: 15, counterMax: 35, deliveryMin: 40, deliveryMax: 70 })).toEqual({
      counterMin: 15,
      counterMax: 35,
      deliveryMin: 40,
      deliveryMax: 70
    });
    expect(sanitizePrepTimes({ counterMin: 50, counterMax: 20, deliveryMin: 1, deliveryMax: 900 })).toEqual({
      counterMin: 50,
      counterMax: 50,
      deliveryMin: 5,
      deliveryMax: 180
    });
    expect(sanitizePrepTimes('lixo')).toEqual({ counterMin: 20, counterMax: 40, deliveryMin: 30, deliveryMax: 90 });
  });
});
