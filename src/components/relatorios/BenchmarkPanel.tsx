import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { BENCHMARK_DAYS, METRICS, MIN_ORDERS, MIN_PEERS, type MetricId } from '../../utils/benchmark';
import { EmptyState } from '../EmptyState';
import { LoadingRows } from '../ui';

type Result = Awaited<ReturnType<typeof api.benchmark>>;

const format = (id: MetricId, value: number) => {
  const unit = METRICS[id].unit;
  if (unit === 'brl') return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (unit === 'percent') return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
};

/** O que fazer quando a métrica está pior que a mediana do grupo. */
const TIPS: Record<MetricId, string> = {
  ticket: 'Combos, adicionais e sugestão de bebida no atendimento costumam subir o ticket.',
  ordersPerDay: 'Campanhas para quem sumiu e o recuperador de carrinho trazem pedido sem gastar com anúncio.',
  cancelRate: 'Veja o motivo dos cancelamentos em Satisfação: muitas vezes é produto em falta ou cozinha cheia.',
  rating: 'Veja as notas baixas e os comentários em Satisfação para achar o que se repete.',
  repeatRate: 'A automação "Segundo pedido" e o cupom para quem pediu uma vez ajudam o cliente a voltar.'
};

/**
 * Comparação anônima: os números da loja nos últimos 30 dias e a mediana de lojas parecidas no Delivery das Quebradas.
 * Nenhuma loja vê o número de outra.
 */
export function BenchmarkPanel({ onBack }: { onBack: () => void }) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .benchmark()
      .then(setResult)
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  }, []);

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Análises</p>
        <h1>Comparar com o mercado</h1>
        <span>
          Seus números dos últimos {BENCHMARK_DAYS} dias ao lado da mediana de lojas parecidas que usam o Delivery das Quebradas. A
          comparação é anônima: ninguém vê o número de outra loja, e o grupo só aparece com pelo menos {MIN_PEERS}{' '}
          lojas.
        </span>
      </header>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!result && !error && <LoadingRows />}
      {result && !result.comparison && (
        <EmptyState icon="trend" title="Ainda não há lojas parecidas suficientes para comparar.">
          A comparação aparece quando houver pelo menos {MIN_PEERS} outras lojas ativas (com {MIN_ORDERS} pedidos ou
          mais no mês) no seu grupo.
        </EmptyState>
      )}
      {result?.comparison && (
        <>
          <p className="store-tool-hint">
            Comparando com {result.comparison.peers} lojas: {result.comparison.group}.
          </p>
          <div className="benchmark-list">
            {result.comparison.metrics.map((metric) => (
              <article key={metric.id} className={metric.better ? 'is-better' : 'is-worse'}>
                <span>{METRICS[metric.id].label}</span>
                <strong>{format(metric.id, metric.own)}</strong>
                <small>
                  Mediana do grupo: {format(metric.id, metric.median)}
                  {metric.diffPercent !== 0 &&
                    ` · você está ${Math.abs(metric.diffPercent)}% ${metric.diffPercent > 0 ? 'acima' : 'abaixo'}`}
                </small>
                {!metric.better && <p>{TIPS[metric.id]}</p>}
              </article>
            ))}
          </div>
          {result.comparison.metrics.length === 0 && (
            <p className="store-tool-hint">Sua loja ainda não tem pedidos suficientes no período para comparar.</p>
          )}
        </>
      )}
    </section>
  );
}
