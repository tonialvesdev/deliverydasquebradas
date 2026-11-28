import { afterEach, describe, expect, it } from 'vitest';
import { attendantConfigured } from './atendente';

// Desligados por decisão do negócio (27/11/2026): sem a variável, ficam desligados mesmo com a chave da IA.
const original = { atendente: process.env.ATENDENTE_IA, chave: process.env.ANTHROPIC_API_KEY };
afterEach(() => {
  process.env.ATENDENTE_IA = original.atendente;
  if (original.chave === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = original.chave;
});

describe('recursos de IA desligados', () => {
  it('o atendente de IA só liga com ATENDENTE_IA=1 e a chave', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-teste';
    delete process.env.ATENDENTE_IA;
    expect(attendantConfigured()).toBe(false);
    process.env.ATENDENTE_IA = '1';
    expect(attendantConfigured()).toBe(true);
    delete process.env.ANTHROPIC_API_KEY;
    expect(attendantConfigured()).toBe(false);
  });
});
