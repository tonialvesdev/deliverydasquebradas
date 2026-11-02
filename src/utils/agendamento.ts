import type { StorefrontSettings } from '../types';
import { openingStatus } from './horario';

/**
 * Pedidos agendados no cardápio digital. Os horários são oferecidos de 30 em 30
 * minutos, no fuso de São Paulo (UTC-3, sem horário de verão desde 2019), dentro
 * do horário de funcionamento quando ele está ligado (senão, das 10:00 às 22:30).
 */

export type ScheduleConfig = { enabled: boolean; minLeadMinutes: number; maxDays: number };
export const DEFAULT_SCHEDULE: ScheduleConfig = { enabled: false, minLeadMinutes: 60, maxDays: 7 };
const STEP = 30;
const OFFSET = '-03:00';
const SP_MS = 3 * 3_600_000;

export function scheduleConfig(settings: Partial<StorefrontSettings> | null | undefined): ScheduleConfig {
  const saved = settings?.scheduling;
  return {
    enabled: Boolean(saved?.enabled),
    minLeadMinutes: Math.min(
      24 * 60,
      Math.max(15, Math.round(saved?.minLeadMinutes ?? DEFAULT_SCHEDULE.minLeadMinutes))
    ),
    maxDays: Math.min(30, Math.max(1, Math.round(saved?.maxDays ?? DEFAULT_SCHEDULE.maxDays)))
  };
}

/** "2026-10-25" e "19:30" em São Paulo para um instante. */
const spParts = (date: Date) => {
  const shifted = new Date(date.getTime() - SP_MS).toISOString();
  return { day: shifted.slice(0, 10), time: shifted.slice(11, 16) };
};
const atSp = (day: string, time: string) => new Date(`${day}T${time}:00${OFFSET}`);

/** Abertura pelo horário cadastrado, ou a janela padrão quando o horário está desligado. */
function openAt(settings: Partial<StorefrontSettings>, date: Date) {
  if (settings.openingHours?.enabled) return openingStatus(settings.openingHours, date).open;
  const { time } = spParts(date);
  return time >= '10:00' && time <= '22:30';
}

export type ScheduleDay = { day: string; label: string; slots: { value: string; time: string }[] };

/** Dias e horários que o cliente pode escolher, a partir de agora + antecedência mínima. */
export function scheduleSlots(settings: Partial<StorefrontSettings>, now = new Date()): ScheduleDay[] {
  const config = scheduleConfig(settings);
  if (!config.enabled) return [];
  const earliest = now.getTime() + config.minLeadMinutes * 60_000;
  const today = spParts(now).day;
  const days: ScheduleDay[] = [];
  for (let offset = 0; offset <= config.maxDays; offset++) {
    const day = new Date(atSp(today, '12:00').getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    const slots: ScheduleDay['slots'] = [];
    for (let minute = 0; minute < 1440; minute += STEP) {
      const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
      const date = atSp(day, time);
      if (date.getTime() < earliest || !openAt(settings, date)) continue;
      slots.push({ value: date.toISOString(), time });
    }
    if (slots.length) days.push({ day, label: dayLabel(day, today), slots });
  }
  return days;
}

const WEEKDAY = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
function dayLabel(day: string, today: string) {
  const diff = Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  const [, month, date] = day.split('-');
  return `${WEEKDAY[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${date}/${month}`;
}

/** "hoje às 19:30", "amanhã às 12:00" ou "sex. 25/10 às 19:30". */
export function scheduleLabel(iso: string, now = new Date()) {
  const { day, time } = spParts(new Date(iso));
  const label = dayLabel(day, spParts(now).day);
  return `${label === 'Hoje' || label === 'Amanhã' ? label.toLowerCase() : label} às ${time}`;
}

/** Confere no servidor o horário escolhido: dentro das opções oferecidas agora. */
export function validateSchedule(
  settings: Partial<StorefrontSettings>,
  value: unknown,
  now = new Date()
): { scheduledFor: string } | { error: string } {
  const config = scheduleConfig(settings);
  if (!config.enabled) return { error: 'Esta loja não aceita pedidos agendados.' };
  const date = typeof value === 'string' ? new Date(value) : new Date(NaN);
  if (Number.isNaN(date.getTime())) return { error: 'Escolha o dia e o horário do agendamento.' };
  const iso = date.toISOString();
  const valid = scheduleSlots(settings, now).some((day) => day.slots.some((slot) => slot.value === iso));
  return valid ? { scheduledFor: iso } : { error: 'Esse horário não está mais disponível. Escolha outro.' };
}

/** Pedido agendado já pode ir para o preparo (falta menos que o tempo de preparo). */
export const scheduleDue = (scheduledFor: string | undefined, prepMinutes: number, now = Date.now()) =>
  !scheduledFor || Date.parse(scheduledFor) - prepMinutes * 60_000 <= now;
