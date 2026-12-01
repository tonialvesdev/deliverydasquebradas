import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import { printQueueAlerts } from '../../services/printStation';
import type { PrintJob, StorefrontOrder } from '../../types';

const STATUS: Record<PrintJob['status'], string> = {
  pending: 'Na fila',
  printing: 'Imprimindo',
  sent: 'Impressa',
  failed: 'Com erro',
  skipped: 'Não impressa'
};
const time = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/**
 * Fila de impressão: todas as comandas automáticas recentes, com a situação de cada uma (na fila, impressa, com
 * erro), o botão para imprimir de novo e o de cancelar a que ainda espera na fila. As com problema ficam no topo,
 * com "Tentar de novo todas".
 */
export function PrintQueuePanel({ onBack }: { onBack: () => void }) {
  const feed = useLiveFeed();
  const [jobs, setJobs] = useState<PrintJob[] | null>(null);
  const [orders, setOrders] = useState<Map<string, StorefrontOrder>>(new Map());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, current] = await Promise.all([api.printJobs(100), api.storefrontOrders().catch(() => [])]);
      setJobs(list);
      setOrders(new Map(current.map((order) => [order.id, order])));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar a fila.');
    }
  }, []);
  // Atualiza quando um pedido muda (o servidor avisa na hora) e a cada 10 segundos.
  useEffect(() => {
    void load();
  }, [load, feed.orders]);
  useEffect(() => {
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const { failed, stuck } = useMemo(() => printQueueAlerts(jobs ?? []), [jobs]);
  const problems = useMemo(() => new Set([...failed, ...stuck].map((job) => job.id)), [failed, stuck]);
  const ordered = useMemo(
    () => [...(jobs ?? [])].sort((a, b) => Number(problems.has(b.id)) - Number(problems.has(a.id))),
    [jobs, problems]
  );

  const retry = async (id: string) => {
    setBusy(id);
    await api.retryPrintJob(id).catch(() => undefined);
    setBusy('');
    await load();
  };
  const cancel = async (id: string) => {
    setBusy(id);
    try {
      await api.cancelPrintJob(id);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível cancelar.');
    }
    setBusy('');
    await load();
  };
  const retryAll = async () => {
    setBusy('all');
    for (const job of failed) await api.retryPrintJob(job.id).catch(() => undefined);
    setBusy('');
    await load();
  };

  return (
    <section className="operations-module store-tool print-queue">
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Operação</p>
        <h1>Fila de impressão</h1>
        <span>
          As comandas automáticas dos últimos dias: o que já saiu, o que está na fila e o que deu erro. Quem imprime é o
          app Delivery das Quebradas aberto no computador da impressora.
        </span>
      </header>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!jobs && !error && <p className="ui-loading">Carregando…</p>}

      {jobs && (
        <div className="print-queue-summary">
          {failed.length > 0 ? (
            <div className="stock-alert is-danger">
              <strong>
                {failed.length === 1 ? '1 comanda não imprimiu' : `${failed.length} comandas não imprimiram`}
              </strong>
              <span>Confira se a impressora está ligada, com papel e com o cabo no lugar, e tente de novo.</span>
              <button type="button" className="button" disabled={busy === 'all'} onClick={() => void retryAll()}>
                {busy === 'all' ? 'Mandando…' : 'Tentar de novo todas'}
              </button>
            </div>
          ) : stuck.length > 0 ? (
            <div className="stock-alert is-info">
              <strong>Comandas esperando há mais de 2 minutos</strong>
              <span>O app do computador da impressora está aberto? Elas saem sozinhas quando ele voltar.</span>
            </div>
          ) : (
            <div className="stock-alert is-info">
              <strong>Tudo certo</strong>
              <span>Nenhuma comanda com erro.</span>
            </div>
          )}
        </div>
      )}

      {jobs && !jobs.length && (
        <p className="ui-empty is-compact">
          Nenhuma comanda automática ainda. Ligue a impressão automática na tela Impressora.
        </p>
      )}
      <ul className="print-queue-list">
        {ordered.map((job) => {
          const order = orders.get(job.orderId);
          const problem = problems.has(job.id);
          return (
            <li key={job.id} className={`is-${job.status}${problem ? ' is-problem' : ''}`}>
              <span className="print-queue-number">#{job.ticketNumber ?? order?.ticketNumber ?? job.orderNumber}</span>
              <span className="print-queue-info">
                <b>{order?.customerName ?? 'Pedido'}</b>
                <small>
                  Criada {day(job.createdAt)} às {time(job.createdAt)}
                  {job.sentAt ? ` · saiu às ${time(job.sentAt)}` : ''}
                  {job.cancelledAt
                    ? ` · ${job.sentAt ? 'reimpressão cancelada' : 'impressão cancelada'} às ${time(job.cancelledAt)}`
                    : job.reprint
                      ? ' · reimpressão'
                      : ''}
                  {job.attempts > 1 && job.status !== 'sent' ? ` · ${job.attempts} tentativas` : ''}
                </small>
                {job.error && <small className="print-queue-error">{job.error}</small>}
              </span>
              <span className={`print-queue-status is-${job.status}`}>{STATUS[job.status]}</span>
              {/* Na fila (impressora desligada, sem papel ou o app fechado): dá para desistir antes de sair. */}
              {(job.status === 'pending' || (job.status === 'printing' && (job.claimedUntil ?? 0) <= Date.now())) && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy === job.id}
                  onClick={() => void cancel(job.id)}
                >
                  {busy === job.id
                    ? 'Cancelando…'
                    : job.reprint || job.sentAt
                      ? 'Cancelar reimpressão'
                      : 'Cancelar impressão'}
                </button>
              )}
              {/* Pedido cancelado não volta para a cozinha: a comanda dele não tem "Reimprimir". */}
              {(job.status === 'failed' ||
                job.status === 'sent' ||
                (job.status === 'skipped' && order && order.status !== 'cancelled')) && (
                <button
                  type="button"
                  className={job.status === 'failed' ? 'button' : 'button secondary'}
                  disabled={busy === job.id}
                  onClick={() => void retry(job.id)}
                >
                  {job.status === 'failed' ? 'Tentar de novo' : 'Reimprimir'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
