import { describe, expect, it } from 'vitest';
import { findBrlAmount, parseBrl } from './money';

describe('parseBrl', () => {
  it('entende milhar com ponto e decimal com vírgula', () => {
    expect(parseBrl('1.299,90')).toBe(1299.9);
    expect(parseBrl('12.345.678,05')).toBe(12345678.05);
  });

  it('entende valores sem milhar', () => {
    expect(parseBrl('49,9')).toBe(49.9);
    expect(parseBrl('86,90')).toBe(86.9);
    expect(parseBrl('120')).toBe(120);
  });

  it('distingue ponto de milhar de ponto decimal quando não há vírgula', () => {
    expect(parseBrl('1.299')).toBe(1299);
    expect(parseBrl('1299.90')).toBe(1299.9);
    expect(parseBrl('49.9')).toBe(49.9);
  });

  it('devolve zero sem número', () => {
    expect(parseBrl('')).toBe(0);
    expect(parseBrl('a confirmar')).toBe(0);
  });
});

describe('findBrlAmount', () => {
  it('acha o valor depois de R$ numa mensagem', () => {
    expect(findBrlAmount('Quero 2 pizzas\nTotal: R$ 1.299,90 no pix')).toBe(1299.9);
    expect(findBrlAmount('total R$86,90')).toBe(86.9);
  });

  it('ignora números sem R$', () => {
    expect(findBrlAmount('Rua 12, número 400')).toBe(0);
  });
});
