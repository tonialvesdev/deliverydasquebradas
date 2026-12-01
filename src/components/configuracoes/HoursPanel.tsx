import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { OpeningHours, OpeningShift } from '../../types';
import { DAY_NAMES, DEFAULT_OPENING_HOURS, openingStatus } from '../../utils/horario';
import { LoadingRows } from '../ui';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const MAX_SHIFTS = 3;

/** Horário de funcionamento: fora dele o cardápio digital fecha sozinho e mostra quando abre. */
export function HoursPanel({ onBack }: { onBack: () => void }) {
  const [hours, setHours] = useState<OpeningHours | null>(null);
  const [manualPause, setManualPause] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => {
        setHours(settings.openingHours ?? DEFAULT_OPENING_HOURS);
        setManualPause(!settings.acceptingOrders);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o horário.'));
  }, []);

  const change = (next: OpeningHours) => {
    setHours(next);
    setMessage('');
    setError('');
  };
  const setDay = (day: number, shifts: OpeningShift[]) =>
    hours && change({ ...hours, week: hours.week.map((current, index) => (index === day ? shifts : current)) });
  const setShift = (day: number, index: number, changes: Partial<OpeningShift>) =>
    hours &&
    setDay(
      day,
      hours.week[day].map((shift, i) => (i === index ? { ...shift, ...changes } : shift))
    );

  const save = async () => {
    if (!hours) return;
    if (hours.week.some((shifts) => shifts.some((shift) => !shift.start || !shift.end || shift.start === shift.end)))
      return setError('Revise os horários: início e fim de cada turno, e diferentes entre si.');
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveStorefrontSettings({ openingHours: hours });
      setHours(saved.openingHours ?? hours);
      setMessage(
        hours.enabled
          ? 'Horário salvo. O cardápio digital abre e fecha sozinho.'
          : 'Horário salvo, mas desligado: a loja abre e fecha só pelo botão de pausar.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const status = hours ? openingStatus({ ...hours, enabled: true }) : null;

  return (
    <section
      className="operations-module store-tool hours-panel"
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Configurações</p>
        <h1>Horário de funcionamento</h1>
        <span>
          Fora destes horários o cardápio digital fecha sozinho e mostra ao cliente quando abre. O botão "Pausar
          pedidos" continua valendo a qualquer hora.
        </span>
      </header>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!hours && !error && <LoadingRows />}
      {hours && (
        <div className="store-tool-form">
          <div className="store-tool-checks">
            <label>
              <input
                type="checkbox"
                checked={hours.enabled}
                onChange={(event) => change({ ...hours, enabled: event.target.checked })}
              />{' '}
              Abrir e fechar o cardápio digital pelo horário
            </label>
          </div>
          {status && (
            <p className={`hours-now${status.open ? ' is-open' : ''}`}>
              Pelo horário abaixo, agora: <b>{status.open ? status.text : `fechado · ${status.text}`}</b>
              {manualPause && ' · A loja está pausada manualmente.'}
            </p>
          )}
          <div className="hours-week">
            {ORDER.map((day) => {
              const shifts = hours.week[day] ?? [];
              return (
                <div key={day} className={`hours-day${shifts.length ? '' : ' is-closed'}`}>
                  <label className="hours-day-name">
                    <input
                      type="checkbox"
                      checked={shifts.length > 0}
                      onChange={(event) => setDay(day, event.target.checked ? [{ start: '18:00', end: '23:00' }] : [])}
                    />{' '}
                    {DAY_NAMES[day]}
                  </label>
                  <div className="hours-shifts">
                    {!shifts.length && <span className="hours-closed">Fechado</span>}
                    {shifts.map((shift, index) => (
                      <span key={index} className="hours-shift">
                        <input
                          type="time"
                          value={shift.start}
                          onChange={(event) => setShift(day, index, { start: event.target.value })}
                          aria-label={`${DAY_NAMES[day]}: abre às`}
                        />
                        <span>às</span>
                        <input
                          type="time"
                          value={shift.end}
                          onChange={(event) => setShift(day, index, { end: event.target.value })}
                          aria-label={`${DAY_NAMES[day]}: fecha às`}
                        />
                        {shift.end && shift.start && shift.end < shift.start && <small>até o dia seguinte</small>}
                        <button
                          type="button"
                          onClick={() =>
                            setDay(
                              day,
                              shifts.filter((_, i) => i !== index)
                            )
                          }
                          aria-label="Remover turno"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {shifts.length > 0 && shifts.length < MAX_SHIFTS && (
                      <button
                        type="button"
                        className="hours-add"
                        onClick={() => setDay(day, [...shifts, { start: '18:00', end: '23:00' }])}
                      >
                        + turno
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="store-tool-actions">
            <button
              type="button"
              onClick={() =>
                change({ ...hours, week: hours.week.map(() => hours.week[1].map((shift) => ({ ...shift }))) })
              }
            >
              Copiar segunda para todos os dias
            </button>
            <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Salvando…' : 'Salvar horário'}
            </button>
          </div>
          {message && (
            <p className="store-tool-message" role="status">
              {message}
            </p>
          )}
          <p className="store-tool-hint">
            Os horários seguem o fuso de Brasília. Um turno que termina antes de começar (ex.: 18:00 às 02:00) vale até
            o dia seguinte. Pedidos lançados no PDV não são afetados.
          </p>
        </div>
      )}
    </section>
  );
}
