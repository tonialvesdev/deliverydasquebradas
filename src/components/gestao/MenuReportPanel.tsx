import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { MenuReportRow, MenuReportTag } from '../../utils/relatorioCardapio';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const percent = (value?: number) =>
  value === undefined ? '—' : `${(value * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

const TAG: Record<MenuReportTag, { label: string; tip: string }> = {
  campeao: { label: 'Campeão', tip: 'Está entre os que mais faturam. Vale destacar no topo do cardápio.' },
  'abre-e-nao-pede': {
    label: 'Abrem e não pedem',
    tip: 'Muita gente abre e pouca gente pede: revise a foto, o preço ou a descrição.'
  },
  'ninguem-abre': {
    label: 'Ninguém abre',
    tip: 'Quase ninguém chega até ele: mude de posição, ponha foto ou coloque nos destaques.'
  },
  'sem-dados': { label: 'Sem dados', tip: '' }
};

/**
 * Relatório do cardápio: aberturas e adições no cardápio digital (contadas sem dado pessoal), pedidos e
 * faturamento de cada produto, com o que fazer em cada caso.
 */
export function MenuReportPanel({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<{ tracked: boolean; rows: MenuReportRow[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setReport(null);
    api
      .menuReport(days)
      .then((result) => active && setReport(result))
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    return () => {
      active = false;
    };
  }, [days]);

  const rows = report?.rows ?? [];
  const totals = rows.reduce(
    (sum, row) => ({
      views: sum.views + row.views,
      adds: sum.adds + row.adds,
      orders: sum.orders + row.orders,
      revenue: sum.revenue + row.revenue
    }),
    { views: 0, adds: 0, orders: 0, revenue: 0 }
  );
  const attention = rows.filter((row) => row.tag === 'abre-e-nao-pede' || row.tag === 'ninguem-abre');

  return (
    <section className={`operations-module store-tool menu-report${embedded ? ' is-embedded' : ''}`}>
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Análises</p>
          <h1>Relatório do cardápio</h1>
          <span>
            Quantas vezes cada produto foi aberto e adicionado no cardápio digital e quantas vezes saiu nos pedidos. Os
            itens que muita gente abre e pouca gente pede aparecem em destaque.
          </span>
        </header>
      )}
      <div className="store-tool-periods" role="group" aria-label="Período">
        {[7, 30, 90].map((value) => (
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
      {!report && !error && <p className="menu-report-loading ui-loading">Carregando…</p>}
      {report && (
        <>
          {!report.tracked && (
            <p className="menu-report-notice">
              A contagem de aberturas começou agora: os números aparecem conforme os clientes usarem o cardápio digital.
              Pedidos e faturamento já valem para o período inteiro.
            </p>
          )}
          <div className="menu-report-cards">
            <div>
              <small>Aberturas</small>
              <strong>{totals.views.toLocaleString('pt-BR')}</strong>
            </div>
            <div>
              <small>Adicionados ao carrinho</small>
              <strong>{totals.adds.toLocaleString('pt-BR')}</strong>
            </div>
            <div>
              <small>Pedidos com o produto</small>
              <strong>{totals.orders.toLocaleString('pt-BR')}</strong>
            </div>
            <div>
              <small>Faturamento dos produtos</small>
              <strong>{money(totals.revenue)}</strong>
            </div>
          </div>
          {attention.length > 0 && (
            <div className="menu-report-attention">
              <strong>Vale olhar</strong>
              <ul>
                {attention.slice(0, 5).map((row) => (
                  <li key={row.productId}>
                    <b>{row.name}</b>: {TAG[row.tag!].tip}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {rows.length ? (
            <div className="menu-report-table" role="table" aria-label="Produtos do cardápio">
              <div className="menu-report-row is-head" role="row">
                <span role="columnheader">Produto</span>
                <span role="columnheader">Aberturas</span>
                <span role="columnheader">No carrinho</span>
                <span role="columnheader">Pedidos</span>
                <span role="columnheader">Conversão</span>
                <span role="columnheader">Faturamento</span>
              </div>
              {rows.map((row) => (
                <div key={row.productId} className="menu-report-row" role="row">
                  <span role="cell" className="menu-report-name">
                    <strong>{row.name}</strong>
                    <small>{row.category}</small>
                    {row.tag && row.tag !== 'sem-dados' && (
                      <em className={`menu-report-tag is-${row.tag}`} title={TAG[row.tag].tip}>
                        {TAG[row.tag].label}
                      </em>
                    )}
                  </span>
                  <span role="cell" data-label="Aberturas">
                    {row.views}
                  </span>
                  <span role="cell" data-label="No carrinho">
                    {row.adds}
                  </span>
                  <span role="cell" data-label="Pedidos">
                    {row.orders}
                  </span>
                  <span role="cell" data-label="Conversão">
                    {percent(row.conversion)}
                  </span>
                  <span role="cell" data-label="Faturamento">
                    {money(row.revenue)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="menu-report-notice">Cadastre produtos no Gestor de cardápio para ver o relatório.</p>
          )}
        </>
      )}
    </section>
  );
}
