import { describe, expect, it } from 'vitest';
import { calcularRepasse, pausadoPorDebito, quartaDoPagamento, semanaDaQuarta } from './repasses';

describe('repasse semanal dos entregadores', () => {
  it('entrega de quarta a terça é paga na quarta seguinte (horário de Brasília)', () => {
    // Quinta, 3/12/2026 às 20h em Brasília → quarta 9/12.
    expect(quartaDoPagamento(Date.parse('2026-12-03T23:00:00Z'))).toBe('2026-12-09');
    // Terça, 8/12 às 23h em Brasília (quarta 2h UTC) → ainda quarta 9/12.
    expect(quartaDoPagamento(Date.parse('2026-12-09T02:00:00Z'))).toBe('2026-12-09');
    // A própria quarta, 9/12 → quarta 16/12.
    expect(quartaDoPagamento(Date.parse('2026-12-09T15:00:00Z'))).toBe('2026-12-16');
    const semana = semanaDaQuarta('2026-12-09');
    expect(new Date(semana.de).toISOString()).toBe('2026-12-02T03:00:00.000Z');
    expect(new Date(semana.ate).toISOString()).toBe('2026-12-09T03:00:00.000Z');
  });

  it('abate no máximo 30% do repasse e o resto do débito fica para a próxima', () => {
    expect(calcularRepasse(10_000, 5_000)).toEqual({
      brutoCentavos: 10_000,
      acumuladoCentavos: 0,
      abatidoCentavos: 3_000,
      liquidoCentavos: 7_000,
      acumula: false
    });
    expect(calcularRepasse(10_000, 1_000).abatidoCentavos).toBe(1_000);
  });

  it('abaixo de R$ 10 acumula para a quarta seguinte', () => {
    expect(calcularRepasse(800, 0)).toMatchObject({ liquidoCentavos: 800, acumula: true });
    expect(calcularRepasse(800, 0, 600)).toMatchObject({ liquidoCentavos: 1_400, acumula: false });
  });

  it('débito acima de R$ 150 pausa a conta', () => {
    expect(pausadoPorDebito(15_000)).toBe(false);
    expect(pausadoPorDebito(15_001)).toBe(true);
  });
});
