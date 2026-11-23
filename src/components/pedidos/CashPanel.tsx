import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type CashSessionView } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import { PAYMENT_NAMES, parseAmount, type PaymentKey } from '../../utils/caixa';
import { LoadingRows } from '../ui';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const PAYMENTS: PaymentKey[] = ['cash', 'card', 'pix', 'pending'];

function Difference({ value }: { value: number }) {
  if (Math.abs(value) < 0.005) return <em className="store-tool-badge is-ok">Bateu</em>;
  return (
    <em className={`store-tool-badge ${value > 0 ? 'is-paused' : 'cash-short'}`}>
      {value > 0 ? `Sobra de ${money(value)}` : `Falta de ${money(-value)}`}
    </em>
  );
}

/** Controle de caixa: abrir com troco, sangria e reforço, fechar contando a gaveta e o histórico. */
export function CashPanel({ onBack, canSeeHistory }: { onBack: () => void; canSeeHistory: boolean }) {
  const feed = useLiveFeed();
  const [current, setCurrent] = useState<CashSessionView | null>(null);
  const [history, setHistory] = useState<CashSessionView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [opening, setOpening] = useState('');
  const [movement, setMovement] = useState<{ type: 'withdrawal' | 'deposit'; amount: string; note: string } | null>(
    null
  );
  const [closing, setClosing] = useState<{ counted: string; note: string } | null>(null);
  const [justClosed, setJustClosed] = useState<CashSessionView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api
        .cash()
        .then((data) => {
          setCurrent(data.current);
          setHistory(data.history);
          setLoaded(true);
        })
        .catch((reason) => {
          setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o caixa.');
          setLoaded(true);
        }),
    []
  );
  useEffect(() => {
    void load();
  }, [load]);
  // Pedido novo, cancelado ou com valor confirmado: o resumo do caixa acompanha.
  const ordersKey = useMemo(
    () => (feed.orders ?? []).map((order) => `${order.id}:${order.status}:${order.total}:${order.payment}`).join('|'),
    [feed.orders]
  );
  useEffect(() => {
    if (!ordersKey) return;
    const timer = window.setTimeout(() => void load(), 600);
    return () => window.clearTimeout(timer);
  }, [ordersKey, load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  };

  const openCash = () =>
    run(async () => {
      if (Number.isNaN(parseAmount(opening || '0'))) throw new Error('Informe o valor do troco (ex.: 100,00).');
      setCurrent(await api.openCash(opening || '0'));
      setOpening('');
      setJustClosed(null);
    });
  const saveMovement = () =>
    run(async () => {
      if (!movement) return;
      setCurrent(await api.cashMovement(movement.type, movement.amount, movement.note));
      setMovement(null);
    });
  const closeCash = () =>
    run(async () => {
      if (!closing) return;
      const closed = await api.closeCash(closing.counted, closing.note);
      setClosing(null);
      setCurrent(null);
      setJustClosed(closed);
      await load();
    });

  const summary = current?.summary;
  const counted = closing ? parseAmount(closing.counted) : NaN;

  return (
    <section
      className="operations-module store-tool cash-panel"
      style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Financeiro do dia</p>
        <h1>Controle de caixa</h1>
        <span>
          Abra o caixa com o troco, registre sangrias e reforços e, no fim do expediente, conte o dinheiro da gaveta: o
          sistema mostra se bateu com as vendas.
        </span>
      </header>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!loaded && <LoadingRows />}

      {justClosed && (
        <div className="store-tool-form cash-closed-card" role="status">
          <h2>Caixa fechado</h2>
          <p>
            Esperado na gaveta: <b>{money(justClosed.summary.expectedCash)}</b> · contado:{' '}
            <b>{money(justClosed.countedCash ?? 0)}</b> <Difference value={justClosed.summary.difference ?? 0} />
          </p>
          <p className="store-tool-hint">
            Vendas do período: {money(justClosed.summary.total)} em {justClosed.summary.orders}{' '}
            {justClosed.summary.orders === 1 ? 'pedido' : 'pedidos'}.
          </p>
        </div>
      )}

      {loaded && !current && (
        <div className="store-tool-form">
          <h2>Abrir o caixa</h2>
          <div className="store-tool-grid">
            <label>
              <span>Troco inicial na gaveta (R$)</span>
              <input
                inputMode="decimal"
                placeholder="0,00"
                value={opening}
                onChange={(event) => setOpening(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void openCash();
                }}
              />
            </label>
          </div>
          <p className="store-tool-hint">As vendas contam a partir da abertura. Pedidos cancelados ficam de fora.</p>
          <div className="store-tool-actions">
            <button type="button" className="store-tool-primary" disabled={busy} onClick={() => void openCash()}>
              {busy ? 'Abrindo…' : 'Abrir caixa'}
            </button>
          </div>
        </div>
      )}

      {current && summary && (
        <>
          <p className="cash-status">
            <em className="store-tool-badge is-ok">Caixa aberto</em> desde {when(current.openedAt)} por{' '}
            {current.openedBy} · troco inicial {money(current.openingAmount)}
          </p>
          <div className="store-tool-metrics">
            <article>
              <span>Vendas no caixa</span>
              <strong>{money(summary.total)}</strong>
              <small>
                {summary.orders} {summary.orders === 1 ? 'pedido' : 'pedidos'}
              </small>
            </article>
            <article>
              <span>Dinheiro esperado na gaveta</span>
              <strong>{money(summary.expectedCash)}</strong>
              <small>Troco + dinheiro + reforços − sangrias</small>
            </article>
            <article>
              <span>Sangrias</span>
              <strong>{money(summary.withdrawals)}</strong>
              <small>Reforços: {money(summary.deposits)}</small>
            </article>
          </div>

          <div className="store-tool-table-wrap">
            <table className="store-tool-table cash-payments">
              <thead>
                <tr>
                  <th>Forma de pagamento</th>
                  <th>Pedidos</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {PAYMENTS.filter((key) => key !== 'pending' || summary.byPayment.pending.count).map((key) => (
                  <tr key={key}>
                    <td>{PAYMENT_NAMES[key]}</td>
                    <td>{summary.byPayment[key].count}</td>
                    <td>{key === 'pending' ? 'Confirme o valor no PDV' : money(summary.byPayment[key].total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!movement && !closing && (
            <div className="store-tool-actions cash-actions">
              <button type="button" onClick={() => setMovement({ type: 'withdrawal', amount: '', note: '' })}>
                Sangria (retirar)
              </button>
              <button type="button" onClick={() => setMovement({ type: 'deposit', amount: '', note: '' })}>
                Reforço (colocar)
              </button>
              <button
                type="button"
                className="store-tool-primary"
                onClick={() => setClosing({ counted: '', note: '' })}
              >
                Fechar caixa
              </button>
            </div>
          )}

          {movement && (
            <div className="store-tool-form">
              <h2>
                {movement.type === 'withdrawal'
                  ? 'Sangria: dinheiro que sai da gaveta'
                  : 'Reforço: dinheiro que entra na gaveta'}
              </h2>
              <div className="store-tool-grid">
                <label>
                  <span>Valor (R$)</span>
                  <input
                    autoFocus
                    inputMode="decimal"
                    placeholder="0,00"
                    value={movement.amount}
                    onChange={(event) => setMovement({ ...movement, amount: event.target.value })}
                  />
                </label>
                <label>
                  <span>{movement.type === 'withdrawal' ? 'Motivo' : 'Observação (opcional)'}</span>
                  <input
                    maxLength={120}
                    placeholder={movement.type === 'withdrawal' ? 'Ex.: pagamento do gás' : 'Ex.: mais troco'}
                    value={movement.note}
                    onChange={(event) => setMovement({ ...movement, note: event.target.value })}
                  />
                </label>
              </div>
              <div className="store-tool-actions">
                <button type="button" onClick={() => setMovement(null)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="store-tool-primary"
                  disabled={busy}
                  onClick={() => void saveMovement()}
                >
                  Lançar
                </button>
              </div>
            </div>
          )}

          {closing && (
            <div className="store-tool-form">
              <h2>Fechar o caixa</h2>
              <div className="store-tool-grid">
                <label>
                  <span>Dinheiro contado na gaveta (R$)</span>
                  <input
                    autoFocus
                    inputMode="decimal"
                    placeholder="0,00"
                    value={closing.counted}
                    onChange={(event) => setClosing({ ...closing, counted: event.target.value })}
                  />
                </label>
                <label>
                  <span>Observação (opcional)</span>
                  <input
                    maxLength={300}
                    value={closing.note}
                    onChange={(event) => setClosing({ ...closing, note: event.target.value })}
                  />
                </label>
              </div>
              {!Number.isNaN(counted) && closing.counted.trim() && (
                <p className="cash-preview">
                  Esperado: <b>{money(summary.expectedCash)}</b>{' '}
                  <Difference value={Math.round((counted - summary.expectedCash) * 100) / 100} />
                </p>
              )}
              {summary.byPayment.pending.count > 0 && (
                <p className="store-tool-hint">
                  Há {summary.byPayment.pending.count} {summary.byPayment.pending.count === 1 ? 'pedido' : 'pedidos'}{' '}
                  com valor a confirmar, que ainda não entram na soma.
                </p>
              )}
              <div className="store-tool-actions">
                <button type="button" onClick={() => setClosing(null)}>
                  Voltar
                </button>
                <button
                  type="button"
                  className="store-tool-primary"
                  disabled={busy || !closing.counted.trim()}
                  onClick={() => void closeCash()}
                >
                  {busy ? 'Fechando…' : 'Confirmar fechamento'}
                </button>
              </div>
            </div>
          )}

          {current.movements.length > 0 && (
            <>
              <h2 className="store-tool-subtitle">Lançamentos</h2>
              <div className="cash-movements">
                {[...current.movements].reverse().map((item) => (
                  <article key={item.id} className={`cash-movement is-${item.type}`}>
                    <time>{timeOf(item.at)}</time>
                    <div>
                      <strong>
                        {item.type === 'withdrawal' ? 'Sangria' : 'Reforço'}
                        {item.note ? ` · ${item.note}` : ''}
                      </strong>
                      <small>por {item.by}</small>
                    </div>
                    <b>
                      {item.type === 'withdrawal' ? '−' : '+'} {money(item.amount)}
                    </b>
                  </article>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {canSeeHistory && loaded && (
        <>
          <h2 className="store-tool-subtitle">Fechamentos anteriores</h2>
          {history.length === 0 ? (
            <p className="store-tool-empty ui-empty">Nenhum caixa fechado ainda.</p>
          ) : (
            <div className="store-tool-table-wrap">
              <table className="store-tool-table">
                <thead>
                  <tr>
                    <th>Período</th>
                    <th>Vendas</th>
                    <th>Dinheiro esperado</th>
                    <th>Contado</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((session) => (
                    <tr key={session.id}>
                      <td>
                        {when(session.openedAt)} até {when(session.closedAt!)}
                        <br />
                        <small>
                          {session.openedBy}
                          {session.closedBy && session.closedBy !== session.openedBy
                            ? ` · fechou: ${session.closedBy}`
                            : ''}
                          {session.closingNote ? ` · ${session.closingNote}` : ''}
                        </small>
                      </td>
                      <td>
                        {money(session.summary.total)}
                        <br />
                        <small>
                          {session.summary.orders} {session.summary.orders === 1 ? 'pedido' : 'pedidos'}
                        </small>
                      </td>
                      <td>{money(session.summary.expectedCash)}</td>
                      <td>{money(session.countedCash ?? 0)}</td>
                      <td>
                        <Difference value={session.summary.difference ?? 0} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
