import { describe, expect, it } from 'vitest';
import { IMAGE_COST_MICROS, textCostMicros } from './custos';

describe('custo estimado da IA', () => {
  it('multiplica os tokens pelo preço de cada modelo (micro-dólares)', () => {
    // Haiku: US$ 0,10 entrada e US$ 0,50 saída por milhão.
    expect(textCostMicros('claude-haiku-5-5', 10_000, 1_000)).toBe(1_500);
    // Sonnet: US$ 2 e US$ 10.
    expect(textCostMicros('claude-sonnet-5-5', 10_000, 2_000)).toBe(40_000);
    expect(textCostMicros('claude-opus-5-5', 1_000, 1_000)).toBe(24_000);
    // Modelo desconhecido: preço do Sonnet, para não subestimar.
    expect(textCostMicros('modelo-novo', 1_000, 0)).toBe(2_000);
    expect(textCostMicros('gemini-3.8-flash', -5, 0)).toBe(0);
    expect(IMAGE_COST_MICROS).toBe(20_000);
  });
});
