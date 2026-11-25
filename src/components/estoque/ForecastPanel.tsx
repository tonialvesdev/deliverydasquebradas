import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { formatQuantity } from '../../utils/estoque';
import { shoppingText, type DemandForecast } from '../../utils/previsao';
import { AiAnalysisCard } from '../AiAnalysisCard';
import { EmptyState } from '../EmptyState';
import { LoadingRows } from '../ui';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const shortDay = (day: string) => day.split('-').reverse().slice(0, 2).join('/');

/**
 * Previsão dos próximos 7 dias (média do mesmo dia da semana nas últimas semanas) e a lista de compras pelas
 * fichas técnicas, pronta para mandar ao fornecedor.
 */
export function ForecastPanel({
  onBack,
  businessName,
  embedded = false
}: {
  onBack: () => void;
  businessName: string;
  embedded?: boolean;
}) {
  const [forecast, setForecast] = useState<DemandForecast | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    api
      .demandForecast()
      .then(setForecast)
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar a previsão.'));
  }, []);

  const toBuy = forecast?.shopping.filter((item) => item.buy > 0) ?? [];
  const copy = async () => {
    if (!forecast) return;
    const text = shoppingText(businessName, toBuy, forecast.days[0].day, forecast.days.at(-1)!.day);
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Lista copiada. É só colar na conversa com o fornecedor.');
    } catch {
      setCopied('Não deu para copiar automaticamente. Selecione a lista abaixo e copie.');
    }
  };

  return (
    <section
      className={`operations-module store-tool${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Análises</p>
          <h1>Previsão e compras</h1>
          <span>
            Quantos pedidos os próximos dias devem ter (média do mesmo dia da semana nas últimas 4 semanas) e o que
            comprar para dar conta, pelas fichas técnicas. Não considera feriado, jogo nem chuva: use como ponto de
            partida.
          </span>
        </header>
      )}

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!forecast && !error && <LoadingRows />}
      {forecast && !forecast.weeks && (
        <EmptyState icon="calendar" title="Ainda sem histórico para prever.">
          A previsão aparece depois da primeira semana de pedidos no sistema.
        </EmptyState>
      )}
      {forecast && forecast.weeks > 0 && (
        <>
          <AiAnalysisCard
            kind="previsao"
            days={30}
            agentName="Bruno"
            title="Preparar a semana"
            description="O Bruno lê a previsão e a lista de compras e diz os dias de pico, o que comprar primeiro e como ajustar a equipe."
            action="Pedir plano da semana ao Bruno"
          />
          <div className="forecast-days" role="list">
            {forecast.days.map((day) => (
              <article key={day.day} role="listitem">
                <span>
                  {day.weekday} {shortDay(day.day)}
                </span>
                <strong>{day.orders}</strong>
                <small>pedidos</small>
                <small>{brl(day.revenue)}</small>
              </article>
            ))}
          </div>
          {forecast.products.length > 0 && (
            <p className="store-tool-hint">
              Mais pedidos na semana:{' '}
              {forecast.products
                .slice(0, 8)
                .map((item) => `${item.name} (${item.quantity})`)
                .join(', ')}
              .
            </p>
          )}

          <h2 className="forecast-title">Lista de compras</h2>
          {!forecast.hasRecipes ? (
            <p className="store-tool-hint">
              Cadastre as fichas técnicas em Estoque para o sistema calcular os insumos que vão sair.
            </p>
          ) : (
            <>
              <table className="forecast-table">
                <thead>
                  <tr>
                    <th>Insumo</th>
                    <th>Vai sair na semana</th>
                    <th>Em estoque</th>
                    <th>Comprar</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.shopping.map((item) => (
                    <tr key={item.ingredientId} className={item.buy > 0 ? 'is-buy' : ''}>
                      <td>{item.name}</td>
                      <td>{formatQuantity(item.need, item.unit)}</td>
                      <td>{formatQuantity(item.stock, item.unit)}</td>
                      <td>{item.buy > 0 ? formatQuantity(item.buy, item.unit) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="store-tool-actions">
                <button
                  type="button"
                  className="store-tool-primary"
                  disabled={!toBuy.length}
                  onClick={() => void copy()}
                >
                  Copiar lista para o fornecedor
                </button>
              </div>
              {!toBuy.length && <p className="store-tool-hint">O estoque atual dá conta da semana prevista.</p>}
              {copied && (
                <p className="store-tool-message" role="status">
                  {copied}
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
