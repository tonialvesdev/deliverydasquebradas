import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import type { Business, StorefrontOrder, StorefrontOrderStatus } from '../../types';
import { saveStoredValue, storageKey, storedValue } from '../pdv/storage';
import { usePdvSettings } from '../pdv/usePdvSettings';
import { elapsedText, kitchenQueue, pruneChecked, recentlyReady, timerText, urgencyOf } from './kitchen';

const URGENCY_LABEL = { ok: 'No prazo', soon: 'Quase no limite', late: 'Atrasado' } as const;
/** Mesma lista vazia enquanto os pedidos não chegam: a fila não é recalculada a cada segundo do relógio. */
const NO_ORDERS: StorefrontOrder[] = [];

/**
 * Tela da cozinha: os pedidos em preparo, do mais urgente ao mais folgado, com
 * itens para ir riscando e o botão "Pronto" que manda o pedido para a expedição.
 * Os dados vêm do mesmo feed em tempo real do PDV; os itens riscados ficam só neste aparelho.
 */
export function KitchenDisplay({ business, onBack }: { business: Business; onBack: () => void }) {
  const feed = useLiveFeed();
  const { prepTimes } = usePdvSettings(business.id);
  const [now, setNow] = useState(() => Date.now());
  const checkedKey = storageKey(business.id, 'kds_checked');
  const [checked, setChecked] = useState<Record<string, number[]>>(() => storedValue(checkedKey, {}));
  /** Pedidos com mudança enviada e ainda sem resposta: somem da coluna na hora. */
  const [moving, setMoving] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const orders = feed.orders ?? NO_ORDERS;
  const queue = useMemo(
    () => kitchenQueue(orders, prepTimes).filter((ticket) => !moving.has(ticket.id)),
    [orders, prepTimes, moving]
  );
  const ready = recentlyReady(orders, now).filter((ticket) => !moving.has(ticket.id));
  const late = queue.filter((ticket) => urgencyOf(ticket, now) === 'late').length;

  // Itens riscados de pedidos que já saíram da fila não precisam ficar guardados.
  useEffect(() => {
    if (feed.orders === null) return;
    setChecked((current) => {
      const next = pruneChecked(current, queue);
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [feed.orders, queue]);

  useEffect(() => {
    saveStoredValue(checkedKey, checked);
  }, [checked, checkedKey]);

  const toggleItem = (orderId: string, index: number) => {
    setChecked((current) => {
      const items = new Set(current[orderId] ?? []);
      if (items.has(index)) items.delete(index);
      else items.add(index);
      return { ...current, [orderId]: [...items] };
    });
  };

  const move = async (orderId: string, status: StorefrontOrderStatus, failure: string) => {
    setError('');
    setMoving((current) => new Set(current).add(orderId));
    try {
      await api.updateStorefrontOrder(orderId, status);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : failure);
    } finally {
      // O feed traz o pedido já na coluna nova; até lá ele fica escondido para não piscar.
      window.setTimeout(
        () =>
          setMoving((current) => {
            const next = new Set(current);
            next.delete(orderId);
            return next;
          }),
        1500
      );
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.().catch(() => setError('Este navegador não permitiu a tela cheia.'));
  };

  return (
    <section className={`kitchen-display${fullscreen ? ' is-fullscreen' : ''}`} ref={rootRef}>
      <header className="kitchen-header">
        <div>
          {!fullscreen && (
            <button type="button" className="kitchen-back" onClick={onBack}>
              ‹ Início
            </button>
          )}
          <h1>Cozinha</h1>
          <p>{feed.connected ? 'Atualizando em tempo real' : 'Reconectando… os pedidos continuam sendo consultados'}</p>
        </div>
        <dl className="kitchen-counters">
          <div>
            <dt>Na fila</dt>
            <dd>{queue.length}</dd>
          </div>
          <div className={late ? 'is-late' : ''}>
            <dt>Atrasados</dt>
            <dd>{late}</dd>
          </div>
          <div>
            <dt>Prontos (30 min)</dt>
            <dd>{ready.length}</dd>
          </div>
        </dl>
        <button type="button" className="kitchen-fullscreen" onClick={toggleFullscreen}>
          {fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
        </button>
      </header>

      {error && (
        <p className="kitchen-error" role="alert">
          {error}
        </p>
      )}

      <div className="kitchen-body">
        <div className="kitchen-queue" aria-label="Pedidos em preparo">
          {feed.orders === null && <p className="kitchen-empty ui-loading">Carregando pedidos…</p>}
          {feed.orders !== null && queue.length === 0 && (
            <p className="kitchen-empty ui-empty">
              <strong>Nenhum pedido em preparo.</strong> Assim que um pedido for aceito, ele aparece aqui.
            </p>
          )}
          {queue.map((ticket) => {
            const urgency = urgencyOf(ticket, now);
            const done = new Set(checked[ticket.id] ?? []);
            return (
              <article key={ticket.id} className={`kitchen-ticket is-${urgency}`}>
                <header>
                  <strong>#{ticket.number}</strong>
                  <span className={`kitchen-service is-${ticket.fulfillment}`}>{ticket.service}</span>
                  <span className="kitchen-timer" role="timer" aria-label={URGENCY_LABEL[urgency]}>
                    {urgency === 'late' ? '+' : ''}
                    {timerText(ticket.deadline, now)}
                  </span>
                </header>
                <small className="kitchen-meta">
                  {ticket.customer} · entrou {elapsedText(ticket.startedAt, now)}
                </small>
                <ul>
                  {ticket.items.map((item, index) => (
                    <li key={`${item.name}-${index}`}>
                      <button
                        type="button"
                        className={done.has(index) ? 'is-done' : ''}
                        aria-pressed={done.has(index)}
                        onClick={() => toggleItem(ticket.id, index)}
                      >
                        <b>{item.quantity}x</b> {item.name}
                        {item.details && <small className="kitchen-item-details">{item.details}</small>}
                      </button>
                    </li>
                  ))}
                </ul>
                {ticket.note && (
                  <p className="kitchen-note">
                    <b>Obs.:</b> {ticket.note}
                  </p>
                )}
                <button
                  type="button"
                  className="kitchen-ready"
                  onClick={() => void move(ticket.id, 'delivery', 'Não foi possível marcar como pronto.')}
                >
                  Pronto
                </button>
              </article>
            );
          })}
        </div>

        <aside className="kitchen-ready-list" aria-label="Pedidos prontos">
          <h2>Prontos</h2>
          {ready.length === 0 && (
            <p className="kitchen-empty-small ui-empty is-compact">Nenhum pedido pronto na última meia hora.</p>
          )}
          {ready.map((ticket) => (
            <div key={ticket.id} className="kitchen-ready-item">
              <div>
                <strong>#{ticket.number}</strong>
                <small>
                  {ticket.service} · {elapsedText(ticket.readyAt, now)}
                </small>
              </div>
              <button
                type="button"
                onClick={() => void move(ticket.id, 'preparing', 'Não foi possível voltar o pedido para o preparo.')}
              >
                Voltar ao preparo
              </button>
            </div>
          ))}
        </aside>
      </div>
    </section>
  );
}
