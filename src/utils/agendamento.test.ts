import { describe, expect, it } from 'vitest';
import type { StorefrontSettings } from '../types';
import { scheduleConfig, scheduleDue, scheduleLabel, scheduleSlots, validateSchedule } from './agendamento';

const sp = (iso: string) => new Date(`${iso}-03:00`);
// Sábado, 24/10/2026, 15:10 em São Paulo.
const agora = sp('2026-10-24T15:10:00');
const ligado = (extra: Partial<StorefrontSettings> = {}): Partial<StorefrontSettings> => ({
  scheduling: { enabled: true, minLeadMinutes: 60, maxDays: 2 },
  ...extra
});

describe('pedidos agendados', () => {
  it('limites da configuração', () => {
    expect(scheduleConfig(undefined)).toEqual({ enabled: false, minLeadMinutes: 60, maxDays: 7 });
    expect(scheduleConfig({ scheduling: { enabled: true, minLeadMinutes: 1, maxDays: 99 } })).toEqual({
      enabled: true,
      minLeadMinutes: 15,
      maxDays: 30
    });
  });

  it('sem horário de funcionamento: das 10:00 às 22:30, a partir de agora + antecedência', () => {
    const dias = scheduleSlots(ligado(), agora);
    expect(dias.map((d) => d.label)).toEqual(['Hoje', 'Amanhã', 'seg. 26/10']);
    expect(dias[0].slots[0].time).toBe('16:30'); // 15:10 + 60 min = 16:10 → próximo horário 16:30
    expect(dias[0].slots.at(-1)!.time).toBe('22:30');
    expect(dias[1].slots[0].time).toBe('10:00');
    expect(dias[1].slots[0].value).toBe('2026-10-25T13:00:00.000Z');
  });

  it('com horário de funcionamento: só quando a loja está aberta', () => {
    const horario = {
      enabled: true,
      week: Array.from({ length: 7 }, (_, d) => (d === 0 ? [] : [{ start: '18:00', end: '23:00' }]))
    };
    const dias = scheduleSlots(ligado({ openingHours: horario }), agora);
    expect(dias.map((d) => d.label)).toEqual(['Hoje', 'seg. 26/10']); // domingo fechado
    expect(dias[0].slots.map((s) => s.time)).toEqual([
      '18:00',
      '18:30',
      '19:00',
      '19:30',
      '20:00',
      '20:30',
      '21:00',
      '21:30',
      '22:00',
      '22:30'
    ]);
  });

  it('desligado não oferece nada e o servidor recusa', () => {
    expect(scheduleSlots({}, agora)).toEqual([]);
    expect(validateSchedule({}, '2026-10-25T13:00:00.000Z', agora)).toMatchObject({
      error: expect.stringContaining('não aceita')
    });
  });

  it('servidor aceita só horários oferecidos', () => {
    expect(validateSchedule(ligado(), '2026-10-25T13:00:00.000Z', agora)).toEqual({
      scheduledFor: '2026-10-25T13:00:00.000Z'
    });
    expect(validateSchedule(ligado(), '2026-10-24T18:30:00.000Z', agora)).toMatchObject({ error: expect.any(String) }); // 15:30, antes da antecedência
    expect(validateSchedule(ligado(), '2026-10-25T13:10:00.000Z', agora)).toMatchObject({ error: expect.any(String) }); // fora da grade de 30 min
    expect(validateSchedule(ligado(), '2026-11-20T13:00:00.000Z', agora)).toMatchObject({ error: expect.any(String) }); // longe demais
    expect(validateSchedule(ligado(), 'lixo', agora)).toMatchObject({ error: expect.any(String) });
  });

  it('textos e hora de ir para o preparo', () => {
    expect(scheduleLabel('2026-10-24T22:30:00.000Z', agora)).toBe('hoje às 19:30');
    expect(scheduleLabel('2026-10-25T15:00:00.000Z', agora)).toBe('amanhã às 12:00');
    expect(scheduleLabel('2026-10-30T22:00:00.000Z', agora)).toBe('sex. 30/10 às 19:00');
    expect(scheduleDue(undefined, 30, agora.getTime())).toBe(true);
    expect(scheduleDue('2026-10-24T19:00:00.000Z', 40, agora.getTime())).toBe(false); // 16:00 − 40 min = 15:20; ainda são 15:10
    expect(scheduleDue('2026-10-24T19:00:00.000Z', 60, agora.getTime())).toBe(true); // 16:00 − 60 min = 15:00: já vai para a cozinha
  });
});
