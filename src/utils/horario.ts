import type { OpeningHours, OpeningShift } from '../types';

/**
 * Horário de funcionamento da loja, sempre no fuso de São Paulo (o servidor pode
 * estar em outro fuso). Um turno que termina antes de começar passa da meia-noite:
 * sexta 18:00–02:00 vale até sábado às 2h.
 */

export const DAY_NAMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const WEEK_MINUTES = 7 * 24 * 60;

const zone = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Minuto da semana em São Paulo (domingo 00:00 = 0). */
export function weekMinute(now: Date) {
  const parts = Object.fromEntries(zone.formatToParts(now).map((part) => [part.type, part.value]));
  return WEEKDAYS[parts.weekday] * 1440 + Number(parts.hour) * 60 + Number(parts.minute);
}

const valid = (time: unknown): time is string => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Limpa o horário vindo do painel: até 3 turnos por dia, horas no formato HH:MM. */
export function sanitizeOpeningHours(value: unknown, previous?: OpeningHours): OpeningHours | undefined {
  if (value === undefined) return previous;
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const rawWeek = Array.isArray(input.week) ? input.week : [];
  const week = Array.from({ length: 7 }, (_, day) =>
    (Array.isArray(rawWeek[day]) ? (rawWeek[day] as unknown[]) : []).slice(0, 3).flatMap((raw): OpeningShift[] => {
      const shift = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      return valid(shift.start) && valid(shift.end) && shift.start !== shift.end
        ? [{ start: shift.start, end: shift.end }]
        : [];
    })
  );
  return { enabled: input.enabled === true, week };
}

/** Intervalos da semana em minutos (o turno que passa da meia-noite continua no dia seguinte). */
export function intervals(hours: OpeningHours) {
  return hours.week.flatMap((shifts, day) =>
    shifts.map((shift) => {
      const start = day * 1440 + minutes(shift.start);
      let end = day * 1440 + minutes(shift.end);
      if (end <= start) end += 1440;
      return { start, end };
    })
  );
}

export type OpeningStatus = { open: boolean; text: string };

const clock = (minute: number) =>
  `${String(Math.floor((minute % 1440) / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Aberto agora? E o texto para o cliente: "Aberto até 23:00" ou "Abrimos amanhã às 11:00". */
export function openingStatus(hours: OpeningHours | undefined, now = new Date()): OpeningStatus {
  if (!hours?.enabled) return { open: true, text: '' };
  const list = intervals(hours);
  if (!list.length) return { open: false, text: 'Sem horário de funcionamento cadastrado.' };
  const current = weekMinute(now);
  // Confere a semana atual e o "transbordo" do sábado para o domingo.
  for (const { start, end } of list) {
    for (const shift of [0, -WEEK_MINUTES]) {
      if (current >= start + shift && current < end + shift) return { open: true, text: `Aberto até ${clock(end)}` };
    }
  }
  // Próxima abertura (pode ser na semana seguinte).
  const next = list.map(({ start }) => (start - current + WEEK_MINUTES) % WEEK_MINUTES).sort((a, b) => a - b)[0];
  const opensAt = current + next;
  const daysAhead = Math.floor(opensAt / 1440) - Math.floor(current / 1440);
  const day = Math.floor(opensAt / 1440) % 7;
  const nome = DAY_NAMES[day].toLowerCase();
  const when =
    daysAhead === 0
      ? 'hoje'
      : daysAhead === 1
        ? 'amanhã'
        : daysAhead >= 7
          ? `${day === 0 || day === 6 ? 'no próximo' : 'na próxima'} ${nome}`
          : nome;
  return { open: false, text: `Abrimos ${when} às ${clock(opensAt)}` };
}

/** Horários de um dia em texto: "11:00–15:00 e 18:00–23:00" ou "Fechado". */
export const dayText = (shifts: OpeningShift[]) =>
  shifts.length ? shifts.map((shift) => `${shift.start}–${shift.end}`).join(' e ') : 'Fechado';

/** Semana resumida para o cardápio: dias seguidos com o mesmo horário juntos ("seg a sex: 11:00–23:00"). */
export function weekSummary(hours: OpeningHours) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const lines: { days: string; hours: string }[] = [];
  let group: number[] = [];
  const flush = () => {
    if (!group.length) return;
    const text = dayText(hours.week[group[0]]);
    const first = DAY_SHORT[group[0]].charAt(0).toUpperCase() + DAY_SHORT[group[0]].slice(1);
    lines.push({ days: group.length === 1 ? first : `${first} a ${DAY_SHORT[group[group.length - 1]]}`, hours: text });
    group = [];
  };
  for (const day of order) {
    if (group.length && dayText(hours.week[day]) !== dayText(hours.week[group[0]])) flush();
    group.push(day);
  }
  flush();
  return lines;
}

/** Horário sugerido ao ativar: todos os dias, 18:00 às 23:00. */
export const DEFAULT_OPENING_HOURS: OpeningHours = {
  enabled: false,
  week: Array.from({ length: 7 }, () => [{ start: '18:00', end: '23:00' }])
};

export type BlocoDoDia = {
  /** Minutos desde a meia-noite (0 a 1440). */
  inicio: number;
  fim: number;
  /** "18:00 – 02:00" (o turno inteiro, mesmo quando o bloco é só a parte depois da meia-noite). */
  rotulo: string;
  /** Parte de um turno do dia anterior que passou da meia-noite. */
  continuacao: boolean;
};

const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/**
 * Os blocos da grade da semana, de domingo (0) a sábado (6). Turno que vira a noite (18:00 às 02:00) aparece até a
 * meia-noite no dia dele e o resto no começo do dia seguinte. Turno com início igual ao fim é ignorado.
 */
export function blocosDaSemana(week: OpeningShift[][]): BlocoDoDia[][] {
  const blocos: BlocoDoDia[][] = Array.from({ length: 7 }, () => []);
  week.forEach((turnos, dia) => {
    for (const turno of turnos ?? []) {
      const inicio = minutos(turno.start);
      const fim = minutos(turno.end);
      if (!turno.start || !turno.end || inicio === fim) continue;
      const rotulo = `${turno.start} – ${turno.end}`;
      if (fim > inicio) blocos[dia].push({ inicio, fim, rotulo, continuacao: false });
      else {
        blocos[dia].push({ inicio, fim: 1440, rotulo, continuacao: false });
        if (fim > 0) blocos[(dia + 1) % 7].push({ inicio: 0, fim, rotulo, continuacao: true });
      }
    }
  });
  return blocos.map((lista) => lista.sort((a, b) => a.inicio - b.inicio));
}

/** Horas abertas no dia (para o "Aberto por 6 h" no topo de cada coluna), somando os blocos daquele dia. */
export function horasAbertas(blocos: BlocoDoDia[]) {
  const total = blocos.reduce((soma, bloco) => soma + (bloco.fim - bloco.inicio), 0) / 60;
  return Math.round(total * 10) / 10;
}
