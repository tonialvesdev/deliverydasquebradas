import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { suggestPrepTimes, type PrepSuggestion } from '../../utils/linhaDoTempo';
import { Icon } from '../Icon';
import { pdvStatus } from '../pdv/operacao';
import { orderFulfillment } from '../pdv/orders';
import type { PdvOrder, PrepTimes } from '../pdv/types';

const FIELDS: { key: keyof PrepTimes; group: 'Balcão e mesa' | 'Entrega'; label: string }[] = [
  { key: 'counterMin', group: 'Balcão e mesa', label: 'Mín.' },
  { key: 'counterMax', group: 'Balcão e mesa', label: 'Máx.' },
  { key: 'deliveryMin', group: 'Entrega', label: 'Mín.' },
  { key: 'deliveryMax', group: 'Entrega', label: 'Máx.' }
];

/** Confere os tempos digitados: minutos de 5 a 180 e o mínimo nunca acima do máximo. */
export function prepTimesProblem(times: PrepTimes) {
  if (Object.values(times).some((value) => !Number.isFinite(value) || value < 5 || value > 180))
    return 'Use tempos entre 5 e 180 minutos.';
  if (times.counterMin > times.counterMax || times.deliveryMin > times.deliveryMax)
    return 'O tempo mínimo não pode ser maior que o máximo.';
  return '';
}

/** Botão "Ajustes" do gestor: aceite automático e tempo de preparo (com a sugestão pelo histórico da loja). */
export function GestorAjustes({
  orders,
  autoAccept,
  onAutoAcceptChange,
  prepTimes,
  onPrepTimesChange,
  sugestao,
  checkin
}: {
  orders: PdvOrder[];
  autoAccept: boolean;
  onAutoAcceptChange: (value: boolean) => void;
  prepTimes: PrepTimes;
  onPrepTimesChange: (value: PrepTimes) => void;
  /** Sugestão do servidor (todos os pedidos dos 14 dias); sem ela, a conta usa só os pedidos do quadro. */
  sugestao?: PrepSuggestion | null;
  /** Bloco do check-in por QR (GestorCheckin), montado por quem tem a loja. */
  checkin?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(prepTimes);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLDivElement>(null);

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

  const suggestion = useMemo(
    () =>
      editing
        ? (sugestao ?? suggestPrepTimes(
            orders
              .filter((order) => order.createdAt && !order.offline)
              .map((order) => ({
                createdAt: order.createdAt!,
                status: pdvStatus(order),
                fulfillment: orderFulfillment(order),
                acceptedAt: order.acceptedAt,
                deliveredAt: order.deliveredAt,
                statusHistory: order.statusHistory
              })),
            prepTimes
          ))
        : null,
    [editing, orders, prepTimes, sugestao]
  );

  const startEditing = () => {
    setDraft(prepTimes);
    setProblem('');
    setEditing(true);
  };
  const save = () => {
    const found = prepTimesProblem(draft);
    setProblem(found);
    if (found) return;
    onPrepTimesChange(draft);
    setEditing(false);
  };

  return (
    <div className="gestor-ajustes" ref={box}>
      <button
        type="button"
        className="gestor-topo-botao"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="gear" />
        Ajustes
      </button>
      {open && (
        <section className="gestor-popover gestor-ajustes-painel" role="dialog" aria-label="Ajustes dos pedidos">
          <label className="gestor-interruptor">
            <span>
              <strong>Aceite automático</strong>
              <small>Os pedidos novos entram direto em preparo e a comanda sai sozinha.</small>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoAccept}
              className={autoAccept ? 'is-on' : ''}
              onClick={() => onAutoAcceptChange(!autoAccept)}
            >
              <i />
            </button>
          </label>
          <div className="gestor-preparo">
            <header>
              <strong>Tempo de preparo</strong>
              {!editing && (
                <button type="button" onClick={startEditing}>
                  Editar
                </button>
              )}
            </header>
            {!editing ? (
              <p>
                Balcão e mesa: {prepTimes.counterMin} a {prepTimes.counterMax} min · Entrega: {prepTimes.deliveryMin} a{' '}
                {prepTimes.deliveryMax} min
              </p>
            ) : (
              <>
                {suggestion && (
                  <div className="gestor-sugestao">
                    <p>
                      <strong>Pelo seu histórico:</strong> balcão {suggestion.counterMin} a {suggestion.counterMax} min
                      · entrega {suggestion.deliveryMin} a {suggestion.deliveryMax} min
                      <small>
                        Pedidos dos últimos 14 dias ({suggestion.samples.counter} no balcão,{' '}
                        {suggestion.samples.delivery} na entrega).
                      </small>
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          counterMin: suggestion.counterMin,
                          counterMax: suggestion.counterMax,
                          deliveryMin: suggestion.deliveryMin,
                          deliveryMax: suggestion.deliveryMax
                        })
                      }
                    >
                      Usar
                    </button>
                  </div>
                )}
                <div className="gestor-preparo-campos">
                  {FIELDS.map((field) => (
                    <label key={field.key}>
                      <small>
                        {field.group} · {field.label}
                      </small>
                      <input
                        type="number"
                        min={5}
                        max={180}
                        value={draft[field.key]}
                        onChange={(event) =>
                          setDraft((current) => ({ ...current, [field.key]: Number(event.target.value) }))
                        }
                      />
                    </label>
                  ))}
                </div>
                {problem && (
                  <p className="gestor-erro" role="alert">
                    {problem}
                  </p>
                )}
                <footer>
                  <button type="button" onClick={() => setEditing(false)}>
                    Cancelar
                  </button>
                  <button type="button" className="primary" onClick={save}>
                    Salvar tempos
                  </button>
                </footer>
              </>
            )}
          </div>
          {checkin}
        </section>
      )}
    </div>
  );
}
