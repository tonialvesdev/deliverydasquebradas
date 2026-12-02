import { describe, expect, it } from 'vitest';
import type { OpeningHours } from '../types';
import { blocosDaSemana, horasAbertas, openingStatus, sanitizeOpeningHours, weekMinute, weekSummary } from './horario';

// Datas em UTC; São Paulo é UTC-3.
const sp = (iso: string) => new Date(`${iso}-03:00`);
const semana = (dias: Record<number, { start: string; end: string }[]>): OpeningHours => ({
  enabled: true,
  week: Array.from({ length: 7 }, (_, d) => dias[d] ?? [])
});

describe('horário de funcionamento', () => {
  it('minuto da semana no fuso de São Paulo', () => {
    // 2026-10-25 é domingo.
    expect(weekMinute(sp('2026-10-25T00:30:00'))).toBe(30);
    expect(weekMinute(sp('2026-10-26T18:00:00'))).toBe(1440 + 18 * 60);
  });

  it('aberto dentro do turno, fechado fora, com o próximo horário', () => {
    const horario = semana({
      1: [
        { start: '11:00', end: '15:00' },
        { start: '18:00', end: '23:00' }
      ],
      2: [{ start: '18:00', end: '23:00' }]
    });
    expect(openingStatus(horario, sp('2026-10-26T12:00:00'))).toEqual({ open: true, text: 'Aberto até 15:00' });
    expect(openingStatus(horario, sp('2026-10-26T16:00:00'))).toEqual({ open: false, text: 'Abrimos hoje às 18:00' });
    expect(openingStatus(horario, sp('2026-10-26T23:30:00'))).toEqual({ open: false, text: 'Abrimos amanhã às 18:00' });
    expect(openingStatus(horario, sp('2026-10-28T10:00:00'))).toEqual({
      open: false,
      text: 'Abrimos segunda às 11:00'
    });
  });

  it('mesmo dia da semana que vem', () => {
    const horario = semana({ 6: [{ start: '17:00', end: '18:00' }], 1: [{ start: '17:00', end: '18:00' }] });
    expect(openingStatus(semana({ 6: [{ start: '17:00', end: '18:00' }] }), sp('2026-10-31T23:00:00')).text).toBe(
      'Abrimos no próximo sábado às 17:00'
    );
    expect(openingStatus(semana({ 1: [{ start: '09:00', end: '10:00' }] }), sp('2026-10-26T11:00:00')).text).toBe(
      'Abrimos na próxima segunda às 09:00'
    );
    expect(openingStatus(horario, sp('2026-10-31T23:00:00')).text).toBe('Abrimos segunda às 17:00');
  });

  it('turno que passa da meia-noite, inclusive de sábado para domingo', () => {
    const horario = semana({ 5: [{ start: '18:00', end: '02:00' }], 6: [{ start: '18:00', end: '03:00' }] });
    expect(openingStatus(horario, sp('2026-10-31T01:30:00')).open).toBe(true); // sábado 1h30, turno de sexta
    expect(openingStatus(horario, sp('2026-10-31T02:00:00')).open).toBe(false);
    expect(openingStatus(horario, sp('2026-11-01T02:30:00'))).toEqual({ open: true, text: 'Aberto até 03:00' }); // domingo, turno de sábado
  });

  it('desligado fica sempre aberto; sem turno fica fechado', () => {
    expect(openingStatus(undefined).open).toBe(true);
    expect(openingStatus({ enabled: false, week: [] }).open).toBe(true);
    expect(openingStatus(semana({})).open).toBe(false);
  });

  it('limpa o horário vindo do painel', () => {
    const limpo = sanitizeOpeningHours({
      enabled: true,
      week: [
        [
          { start: '25:00', end: '10:00' },
          { start: '10:00', end: '10:00' },
          { start: '09:00', end: '12:00' }
        ],
        'lixo'
      ]
    });
    expect(limpo).toEqual({ enabled: true, week: [[{ start: '09:00', end: '12:00' }], [], [], [], [], [], []] });
    const anterior = semana({ 1: [{ start: '10:00', end: '12:00' }] });
    expect(sanitizeOpeningHours(undefined, anterior)).toBe(anterior);
  });

  it('resume a semana juntando dias iguais', () => {
    const horario = semana({
      1: [{ start: '11:00', end: '23:00' }],
      2: [{ start: '11:00', end: '23:00' }],
      3: [{ start: '11:00', end: '23:00' }],
      6: [{ start: '18:00', end: '02:00' }]
    });
    expect(weekSummary(horario)).toEqual([
      { days: 'Seg a qua', hours: '11:00–23:00' },
      { days: 'Qui a sex', hours: 'Fechado' },
      { days: 'Sáb', hours: '18:00–02:00' },
      { days: 'Dom', hours: 'Fechado' }
    ]);
  });
});

describe('grade da semana', () => {
  it('turno normal vira um bloco no próprio dia', () => {
    const blocos = blocosDaSemana([[], [{ start: '11:00', end: '15:00' }], [], [], [], [], []]);
    expect(blocos[1]).toEqual([{ inicio: 660, fim: 900, rotulo: '11:00 – 15:00', continuacao: false }]);
    expect(horasAbertas(blocos[1])).toBe(4);
  });

  it('turno que vira a noite continua no começo do dia seguinte (sábado passa para domingo)', () => {
    const blocos = blocosDaSemana([[], [], [], [], [], [], [{ start: '18:00', end: '02:00' }]]);
    expect(blocos[6]).toEqual([{ inicio: 1080, fim: 1440, rotulo: '18:00 – 02:00', continuacao: false }]);
    expect(blocos[0]).toEqual([{ inicio: 0, fim: 120, rotulo: '18:00 – 02:00', continuacao: true }]);
    expect(horasAbertas(blocos[6])).toBe(6);
  });

  it('turno até meia-noite não cria bloco vazio no dia seguinte; início igual ao fim é ignorado', () => {
    const blocos = blocosDaSemana([
      [
        { start: '18:00', end: '00:00' },
        { start: '10:00', end: '10:00' }
      ],
      [],
      [],
      [],
      [],
      [],
      []
    ]);
    expect(blocos[0]).toHaveLength(1);
    expect(blocos[1]).toEqual([]);
  });
});
