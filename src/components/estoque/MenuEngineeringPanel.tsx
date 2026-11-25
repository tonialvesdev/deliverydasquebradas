import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { MENU_CLASSES, type MenuClass, type MenuEngineering } from '../../utils/engenhariaCardapio';
import { AiAnalysisCard } from '../AiAnalysisCard';
import { EmptyState } from '../EmptyState';
import { LoadingRows } from '../ui';

const PERIODS = [7, 30, 90] as const;
const ORDER: MenuClass[] = ['estrela', 'burro-de-carga', 'quebra-cabeca', 'abacaxi'];
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Engenharia de cardápio: cada prato com ficha técnica num quadrante (vende muito ou pouco × margem alta ou baixa),
 * com o que fazer em cada um. O Bruno explica e prioriza as ações.
 */
export function MenuEngineeringPanel({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) {
  const [days, setDays] = useState<number>(30);
  const [report, setReport] = useState<MenuEngineering | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setReport(null);
    setError('');
    api
      .menuEngineering(days)
      .then((value) => active && setReport(value))
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    return () => {
      active = false;
    };
  }, [days]);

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
          <h1>Engenharia de cardápio</h1>
          <span>
            Cada prato com ficha técnica entra num quadrante pelo quanto vende e pelo quanto deixa de margem por unidade
            (preço vendido menos o custo dos insumos). Só entram os pedidos concluídos.
          </span>
        </header>
      )}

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
      {!report && !error && <LoadingRows />}
      {report && !report.rows.length && (
        <EmptyState icon="inbox" title="Nenhum prato com ficha técnica.">
          Cadastre o custo dos pratos em Estoque (ficha técnica). Sem custo, não dá para saber a margem.
        </EmptyState>
      )}
      {report && report.rows.length > 0 && (
        <>
          <AiAnalysisCard
            kind="cardapio"
            days={days}
            agentName="Bruno"
            title="O que fazer com o cardápio"
            description="O Bruno lê a matriz abaixo (só nomes de pratos e números) e diz, em ordem de impacto no lucro, o que mudar em cada prato."
            action="Pedir análise ao Bruno"
          />
          <p className="store-tool-hint">
            Vende muito: {report.popularityCut} unidades ou mais no período. Margem alta: {brl(report.marginCut)} ou
            mais por unidade.
          </p>
          <div className="menu-engineering-grid">
            {ORDER.map((className) => {
              const rows = report.rows.filter((row) => row.className === className);
              return (
                <section key={className} className={`menu-engineering-quadrant is-${className}`}>
                  <h2>
                    {MENU_CLASSES[className].label} <small>{rows.length}</small>
                  </h2>
                  <p>{MENU_CLASSES[className].meaning}</p>
                  <p className="menu-engineering-action">{MENU_CLASSES[className].action}</p>
                  <ul>
                    {rows.map((row) => (
                      <li key={row.productId}>
                        <strong>{row.name}</strong>
                        <span>
                          {row.quantity} vendidos · {brl(row.unitMargin)}/un. · {brl(row.totalMargin)} no período
                        </span>
                      </li>
                    ))}
                    {!rows.length && <li className="is-empty">Nenhum prato aqui.</li>}
                  </ul>
                </section>
              );
            })}
          </div>
          {report.withoutRecipe.length > 0 && (
            <p className="store-tool-hint">
              Vendidos sem ficha técnica (fora da matriz):{' '}
              {report.withoutRecipe
                .slice(0, 10)
                .map((item) => `${item.name} (${item.quantity})`)
                .join(', ')}
              .
            </p>
          )}
        </>
      )}
    </section>
  );
}
