import { describe, expect, it } from 'vitest';
import { samePhone } from './contatosLoja';

describe('WhatsApp da loja confirmado pela conexão', () => {
  it('reconhece o mesmo celular com ou sem o 55 e com ou sem o 9', () => {
    expect(samePhone('21970316482', '+55 21 97031-6482')).toBe(true);
    expect(samePhone('(21) 97031-6482', '552170316482')).toBe(true);
    expect(samePhone('21970316482', '5521970316483')).toBe(false);
    expect(samePhone('', '5521970316482')).toBe(false);
  });
});
