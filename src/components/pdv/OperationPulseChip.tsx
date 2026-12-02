import { useEffect, useMemo, useRef, useState } from 'react';
import { operationPulse, PULSE_WINDOW_MIN, type PulseAction } from './operacao';
import type { PdvOrder } from './types';

const LEVEL_TEXT = { ok: 'Operação em dia', attention: 'Pede atenção', critical: 'Operação apertada' } as const;

/**
 * Termômetro da operação: um selo no topo do PDV (verde, amarelo ou vermelho) que abre o resumo das últimas 2 horas
 * (cancelamentos por motivo, pedidos parados) e recomendações. Cada recomendação só é aplicada com um toque da equipe.
 */
export function OperationPulseChip({
  orders,
  now,
  autoAccept,
  onEnableAutoAccept,
  onRaisePrepTime,
  onOpenStock,
  onShowLate
}: {
  orders: PdvOrder[];
  now: number;
  autoAccept: boolean;
  onEnableAutoAccept: () => void;
  onRaisePrepTime: () => void;
  onOpenStock: () => void;
  onShowLate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  // Recalcula a cada 15 s (não a cada segundo do relógio do quadro).
  const tick = Math.floor(now / 15_000);
  const pulse = useMemo(
    () => operationPulse(orders, { autoAccept, now }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, autoAccept, tick]
  );

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const run = (id: string, action?: PulseAction) => {
    if (action === 'enableAutoAccept') onEnableAutoAccept();
    if (action === 'raisePrepTime') onRaisePrepTime();
    if (action === 'openStock') onOpenStock();
    if (action === 'pauseStore') {
      setOpen(false);
      // Abre o painel da loja (no topo do gestor), onde fica o botão de pausar.
      document.querySelector<HTMLButtonElement>('.gestor-loja-selo')?.click();
      return;
    }
    setApplied((current) => [...current, id]);
  };

  const late = pulse.waitingTooLong + pulse.lateInKitchen;
  const tips = pulse.tips.filter((tip) => !applied.includes(tip.id));

  return (
    <div className="pdv-pulse" ref={box}>
      <button
        type="button"
        className={`pdv-pulse-chip is-${pulse.level}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
        title="Termômetro da operação: como estão as últimas 2 horas"
      >
        <i aria-hidden="true" />
        {LEVEL_TEXT[pulse.level]}
        {tips.length > 0 && <b>{tips.length}</b>}
      </button>
      {open && (
        <section className="pdv-pulse-panel" role="dialog" aria-label="Termômetro da operação">
          <header>
            <strong>Termômetro da operação</strong>
            <span>Últimas {PULSE_WINDOW_MIN / 60} horas</span>
          </header>
          <div className="pdv-pulse-numbers">
            <div>
              <small>Pedidos</small>
              <b>{pulse.received}</b>
            </div>
            <div className={pulse.cancelled.total ? 'is-bad' : ''}>
              <small>Cancelados</small>
              <b>{pulse.cancelled.total}</b>
            </div>
            <button type="button" className={late ? 'is-bad' : ''} disabled={!late} onClick={onShowLate}>
              <small>Atrasados agora</small>
              <b>{late}</b>
            </button>
          </div>
          {pulse.cancelled.byReason.length > 0 && (
            <ul className="pdv-pulse-reasons" aria-label="Cancelamentos por motivo">
              {pulse.cancelled.byReason.map((reason) => (
                <li key={reason.id}>
                  <span>{reason.label}</span>
                  <b>{reason.count}</b>
                </li>
              ))}
            </ul>
          )}
          {tips.length ? (
            <ul className="pdv-pulse-tips" aria-label="Recomendações">
              {tips.map((tip) => (
                <li key={tip.id}>
                  <p>
                    <strong>{tip.text}</strong>
                    <small>{tip.reason}</small>
                  </p>
                  {tip.action && (
                    <button type="button" onClick={() => run(tip.id, tip.action)}>
                      {tip.actionLabel}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="pdv-pulse-calm">
              {pulse.level === 'ok' ? 'Nenhum problema nas últimas 2 horas.' : 'Nada a recomendar por enquanto.'}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
