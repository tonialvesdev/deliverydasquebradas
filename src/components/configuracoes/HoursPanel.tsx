import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { OpeningHours, OpeningShift } from '../../types';
import { blocosDaSemana, DAY_NAMES, DEFAULT_OPENING_HOURS, horasAbertas, openingStatus } from '../../utils/horario';
import { LoadingRows } from '../ui';

/** Segunda primeiro, como a semana de quem trabalha. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const MAX_SHIFTS = 3;
const MARCAS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

/** "Abrimos hoje às 18:00" no meio da frase vira "abrimos hoje às 18:00". */
const minuscula = (texto: string) => (texto ? texto[0].toLocaleLowerCase('pt-BR') + texto.slice(1) : texto);

const horasTexto = (horas: number) => (horas ? `Aberto por ${String(horas).replace('.', ',')} h` : 'Fechado');

/**
 * Horários de funcionamento: a semana numa grade (cada turno é um bloco no dia) e, embaixo, os turnos de cada dia
 * para editar. Fora dos horários a loja fecha sozinha na vitrine e mostra quando abre.
 */
export function HoursPanel({ onBack: _onBack }: { onBack: () => void }) {
  const [hours, setHours] = useState<OpeningHours | null>(null);
  const [manualPause, setManualPause] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [diaAberto, setDiaAberto] = useState<number | null>(null);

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
          ? 'Horários salvos. A loja abre e fecha sozinha na vitrine.'
          : 'Horários salvos, mas desligados: a loja abre e fecha só pela pausa no topo do painel.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const status = hours ? openingStatus({ ...hours, enabled: true }) : null;
  const blocos = hours ? blocosDaSemana(hours.week) : [];

  return (
    <section className="tela horarios">
      <header className="tela-cabecalho">
        <div>
          <h1>Horários</h1>
          <p>Fora destes horários a loja fecha sozinha na vitrine e mostra ao cliente quando abre.</p>
        </div>
        {hours && (
          <button type="button" className="botao-principal" disabled={saving} onClick={() => void save()}>
            {saving ? 'Salvando…' : 'Salvar horários'}
          </button>
        )}
      </header>
      {error && (
        <p className="tela-erro" role="alert">
          {error}
        </p>
      )}
      {!hours && !error && <LoadingRows />}
      {hours && (
        <>
          <div className="ajustes-grupo">
            <section className="ajustes-linha">
              <div>
                <h2>Abrir e fechar pelo horário</h2>
                <p>
                  {status
                    ? `Pelo horário abaixo, agora: ${status.open ? minuscula(status.text) || 'aberto' : `fechado, ${minuscula(status.text)}`}.`
                    : ''}
                  {manualPause ? ' A loja está pausada no topo do painel.' : ''}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                className={`interruptor${hours.enabled ? ' is-on' : ''}`}
                aria-checked={hours.enabled}
                aria-label="Abrir e fechar pelo horário"
                onClick={() => change({ ...hours, enabled: !hours.enabled })}
              >
                <i />
              </button>
            </section>
          </div>

          <div className="horarios-grade" role="img" aria-label="Horários da semana">
            <div className="horarios-reguas" aria-hidden="true">
              {MARCAS.map((hora) => (
                <span key={hora} style={{ top: `${(hora / 24) * 100}%` }}>
                  {String(hora === 24 ? 0 : hora).padStart(2, '0')}:00
                </span>
              ))}
            </div>
            {ORDER.map((day) => (
              <button
                key={day}
                type="button"
                className={`horarios-dia${diaAberto === day ? ' is-aberto' : ''}`}
                onClick={() => setDiaAberto(diaAberto === day ? null : day)}
                aria-label={`Editar ${DAY_NAMES[day]}`}
              >
                <span className="horarios-dia-nome">
                  <strong>{DAY_NAMES[day]}</strong>
                  <small>{horasTexto(horasAbertas(blocos[day]))}</small>
                </span>
                <span className="horarios-coluna">
                  {MARCAS.slice(1, -1).map((hora) => (
                    <i key={hora} style={{ top: `${(hora / 24) * 100}%` }} aria-hidden="true" />
                  ))}
                  {blocos[day].map((bloco) => (
                    <b
                      key={`${bloco.inicio}-${bloco.fim}`}
                      className={bloco.continuacao ? 'is-continuacao' : ''}
                      style={{
                        top: `${(bloco.inicio / 1440) * 100}%`,
                        height: `${((bloco.fim - bloco.inicio) / 1440) * 100}%`
                      }}
                    >
                      {!bloco.continuacao && bloco.fim - bloco.inicio >= 90 && <span>{bloco.rotulo}</span>}
                    </b>
                  ))}
                </span>
              </button>
            ))}
          </div>

          <section className="horarios-edicao" aria-label="Turnos de cada dia">
            <header>
              <h2>Turnos</h2>
              <button
                type="button"
                className="botao-secundario"
                onClick={() =>
                  change({ ...hours, week: hours.week.map(() => hours.week[1].map((shift) => ({ ...shift }))) })
                }
              >
                Copiar segunda para todos os dias
              </button>
            </header>
            {ORDER.map((day) => {
              const shifts = hours.week[day] ?? [];
              return (
                <div key={day} className={`horarios-linha${diaAberto === day ? ' is-destaque' : ''}`}>
                  <label className="horarios-linha-dia">
                    <input
                      type="checkbox"
                      checked={shifts.length > 0}
                      onChange={(event) => setDay(day, event.target.checked ? [{ start: '18:00', end: '23:00' }] : [])}
                    />
                    {DAY_NAMES[day]}
                  </label>
                  <div className="horarios-turnos">
                    {!shifts.length && <span className="horarios-fechado">Fechado</span>}
                    {shifts.map((shift, index) => (
                      <span key={index} className="horarios-turno">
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
                          aria-label={`Remover este turno de ${DAY_NAMES[day]}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {shifts.length > 0 && shifts.length < MAX_SHIFTS && (
                      <button
                        type="button"
                        className="horarios-mais"
                        onClick={() => setDay(day, [...shifts, { start: '18:00', end: '23:00' }])}
                      >
                        + turno
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
          {message && (
            <p className="tela-nota" role="status">
              {message}
            </p>
          )}
          <p className="tela-nota">
            Os horários seguem o fuso de Brasília. Um turno que termina antes de começar (ex.: 18:00 às 02:00) vale até
            o dia seguinte.
          </p>
        </>
      )}
    </section>
  );
}
