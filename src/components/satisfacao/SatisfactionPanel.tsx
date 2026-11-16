import { useEffect, useState } from 'react';
import { api, type ReviewSummary } from '../../services/api/client';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';
import { AiAnalysisCard } from '../AiAnalysisCard';

const PERIODS = [7, 30, 90] as const;

const stars = (rating: number) => (
  <span className="satisfaction-stars" aria-label={`${rating} de 5 estrelas`}>
    {'★'.repeat(rating)}
    <i>{'★'.repeat(5 - rating)}</i>
  </span>
);

/** Avaliações deixadas pelos clientes na página de acompanhamento do pedido. */
export function SatisfactionPanel({ onBack }: { onBack: () => void }) {
  const [days, setDays] = useState<number>(30);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setSummary(null);
    setError('');
    api
      .reviews(days)
      .then((value) => {
        if (active) setSummary(value);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as avaliações.');
      });
    return () => {
      active = false;
    };
  }, [days]);

  const promoters = summary?.count
    ? Math.round(((summary.distribution[3] + summary.distribution[4]) / summary.count) * 100)
    : 0;
  const largest = summary ? Math.max(1, ...summary.distribution) : 1;

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Análises</p>
        <h1>Satisfação dos clientes</h1>
        <span>
          Depois que o pedido sai para entrega ou é concluído, o cliente pode dar de 1 a 5 estrelas e deixar um
          comentário pela página de acompanhamento.
        </span>
      </header>

      <div className="store-tool-periods">
        {PERIODS.map((value) => (
          <button key={value} type="button" className={days === value ? 'active' : ''} onClick={() => setDays(value)}>
            Últimos {value} dias
          </button>
        ))}
      </div>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {/* Mesmo sem avaliações, cancelamentos e conversas passadas para a equipe podem mostrar um padrão. */}
      <AiAnalysisCard
        kind="reclamacoes"
        days={days}
        agentName="Leo"
        title="O que está gerando reclamação"
        description="O Leo lê as notas baixas, os cancelamentos e as conversas do WhatsApp passadas para a equipe neste período (sem nome nem telefone dos clientes) e aponta os problemas que se repetem, com o que fazer."
        action="Pedir análise ao Leo"
      />
      {!summary && !error && <LoadingRows label="Carregando avaliações…" />}
      {summary && summary.count === 0 && (
        <EmptyState icon="star" title="Nenhuma avaliação neste período.">
          O link de acompanhamento que o cliente recebe ao fazer o pedido pelo cardápio digital é onde ele avalia.
        </EmptyState>
      )}

      {summary && summary.count > 0 && (
        <>
          <div className="store-tool-metrics">
            <article>
              <span>Nota média</span>
              <strong>
                {summary.average?.toLocaleString('pt-BR', { minimumFractionDigits: 1 })} <small>de 5</small>
              </strong>
              {stars(Math.round(summary.average ?? 0))}
            </article>
            <article>
              <span>Avaliações</span>
              <strong>{summary.count}</strong>
            </article>
            <article>
              <span>Clientes satisfeitos</span>
              <strong>{promoters}%</strong>
              <small>deram 4 ou 5 estrelas</small>
            </article>
          </div>

          <div className="satisfaction-layout">
            <section className="satisfaction-distribution" aria-label="Distribuição das notas">
              <h2>Distribuição</h2>
              {[5, 4, 3, 2, 1].map((rating) => {
                const count = summary.distribution[rating - 1];
                return (
                  <div key={rating}>
                    <span>{rating} ★</span>
                    <i>
                      <b style={{ width: `${(count / largest) * 100}%` }} />
                    </i>
                    <em>{count}</em>
                  </div>
                );
              })}
            </section>

            <section className="satisfaction-comments" aria-label="Avaliações recentes">
              <h2>Avaliações recentes</h2>
              {summary.recent.map((review) => (
                <article
                  key={`${review.orderNumber}-${review.createdAt}`}
                  className={review.rating <= 2 ? 'is-low' : ''}
                >
                  <header>
                    {stars(review.rating)}
                    <small>
                      Pedido #{review.orderNumber} · {review.customerName} ·{' '}
                      {new Date(review.createdAt).toLocaleDateString('pt-BR')}
                    </small>
                  </header>
                  {review.comment ? <p>{review.comment}</p> : <p className="is-empty">Sem comentário.</p>}
                </article>
              ))}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
