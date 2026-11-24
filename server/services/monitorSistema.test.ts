import { describe, expect, it } from 'vitest';
import { downtimeNotice } from './monitorSistema';

describe('monitor do sistema', () => {
  const agora = Date.parse('2026-11-24T15:30:00.000Z');

  it('não avisa na primeira vez nem em parada curta (atualização)', () => {
    expect(downtimeNotice(null, agora)).toBeNull();
    expect(downtimeNotice(agora - 2 * 60_000, agora)).toBeNull();
  });

  it('avisa quanto tempo o sistema ficou fora, no horário de Brasília', () => {
    const texto = downtimeNotice(agora - 42 * 60_000, agora)!;
    expect(texto).toContain('fora do ar');
    expect(texto).toContain('11:48');
    expect(texto).toContain('12:30');
    expect(texto).toContain('42 min');
  });
});
