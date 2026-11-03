import type { MenuSchedule } from '../../types';

const DAYS = [
  { day: 0, short: 'D', name: 'Domingo' },
  { day: 1, short: 'S', name: 'Segunda' },
  { day: 2, short: 'T', name: 'Terça' },
  { day: 3, short: 'Q', name: 'Quarta' },
  { day: 4, short: 'Q', name: 'Quinta' },
  { day: 5, short: 'S', name: 'Sexta' },
  { day: 6, short: 'S', name: 'Sábado' }
];

export const DEFAULT_SCHEDULE: MenuSchedule = { days: [1, 2, 3, 4, 5], start: '11:00', end: '15:00' };

/** Dias da semana e faixa de horário em que um item ou categoria aparece. */
export function ScheduleFields({ value, onChange }: { value: MenuSchedule; onChange: (next: MenuSchedule) => void }) {
  const toggle = (day: number) =>
    onChange({
      ...value,
      days: value.days.includes(day) ? value.days.filter((item) => item !== day) : [...value.days, day].sort()
    });
  return (
    <div className="menu-schedule">
      <div className="menu-schedule-days" role="group" aria-label="Dias disponíveis">
        {DAYS.map((item) => (
          <button
            key={item.day}
            type="button"
            className={value.days.includes(item.day) ? 'active' : ''}
            aria-pressed={value.days.includes(item.day)}
            aria-label={item.name}
            title={item.name}
            onClick={() => toggle(item.day)}
          >
            {item.short}
          </button>
        ))}
      </div>
      <div className="menu-schedule-hours">
        <label>
          <span>Das</span>
          <input
            type="time"
            value={value.start}
            onChange={(event) => onChange({ ...value, start: event.target.value })}
            required
          />
        </label>
        <label>
          <span>às</span>
          <input
            type="time"
            value={value.end}
            onChange={(event) => onChange({ ...value, end: event.target.value })}
            required
          />
        </label>
      </div>
      {!value.days.length && <small className="menu-schedule-warning">Escolha pelo menos um dia.</small>}
      {value.start === value.end && (
        <small className="menu-schedule-warning">O horário de início e fim são iguais.</small>
      )}
    </div>
  );
}

/** O horário pode ser salvo? (Pelo menos um dia e início diferente do fim.) */
export const scheduleReady = (schedule: MenuSchedule) =>
  schedule.days.length > 0 && Boolean(schedule.start) && Boolean(schedule.end) && schedule.start !== schedule.end;
