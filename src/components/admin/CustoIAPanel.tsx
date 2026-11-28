import { useEffect, useState } from 'react';
import { PLAN_NAMES } from '../../config/planos';
import { api, type AdminAiCosts } from '../../services/api/client';
import type { AgentId } from '../../types';
import { LoadingRows } from '../ui';

const AGENT_NAME: Record<AgentId, string> = {
  delivery_diagnostic: 'Diagnóstico',
  leo: 'Leo',
  bia: 'Bia',
  nina: 'Nina',
  max: 'Max',
  lia: 'Lia',
  dante: 'Dante',
  bruno: 'Bruno'
};
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Acima disso o custo de IA come demais da mensalidade e vale rever o limite. */
const ALERT_SHARE = 0.3;

/** Os últimos 6 meses (AAAA-MM), do atual para trás. */
function lastMonths(now = new Date()) {
  return Array.from({ length: 6 }, (_, back) => {
    const date = new Date(now.getFullYear(), now.getMonth() - back, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  });
}
const monthLabel = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};

/** Custo de IA por loja no mês, comparado com a mensalidade do plano. */
export function CustoIAPanel() {
  const months = lastMonths();
  const [month, setMonth] = useState(months[0]);
  const [data, setData] = useState<AdminAiCosts | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    api
      .adminAiCosts(month)
      .then((result) => live && setData(result))
      .catch((reason) => {
        if (!live) return;
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o custo de IA.');
        setData({ month, usdBrl: 0, totalCostBrl: 0, stores: [] });
      });
    return () => {
      live = false;
    };
  }, [month]);

  return (
    <section className="admin-ai-costs" aria-label="Custo de IA por loja">
      <div className="admin-toolbar">
        <label>
          Mês{' '}
          <select value={month} onChange={(event) => setMonth(event.target.value)}>
            {months.map((item) => (
              <option key={item} value={item}>
                {monthLabel(item)}
              </option>
            ))}
          </select>
        </label>
        {data && !error && (
          <p>
            Total do mês: <strong>{brl(data.totalCostBrl)}</strong>
            <small> Estimado, com o dólar a {brl(data.usdBrl)}.</small>
          </p>
        )}
      </div>
      {error && <p className="admin-error">{error}</p>}
      {!data ? (
        <LoadingRows rows={4} />
      ) : data.stores.length === 0 ? (
        !error && <p className="admin-empty">Nenhuma loja usou IA em {monthLabel(month)}.</p>
      ) : (
        <div className="admin-ai-costs-scroll">
          <table>
            <thead>
              <tr>
                <th>Loja</th>
                <th>Plano</th>
                <th>Usos</th>
                <th>Custo de IA</th>
                <th>Mensalidade</th>
                <th>Parte da mensalidade</th>
              </tr>
            </thead>
            <tbody>
              {data.stores.map((store) => {
                const share = store.priceBrl > 0 ? store.costBrl / store.priceBrl : null;
                return (
                  <tr key={store.userId}>
                    <td>
                      <strong>{store.name}</strong>
                      {store.email && <small>{store.email}</small>}
                    </td>
                    <td>{store.trial ? 'Teste grátis' : store.plan ? PLAN_NAMES[store.plan] : 'Sem plano'}</td>
                    <td>
                      {store.totalUses}
                      <small>
                        {(Object.entries(store.uses) as [AgentId, number][])
                          .map(([agent, count]) => `${AGENT_NAME[agent] ?? agent} ${count}`)
                          .join(', ')}
                      </small>
                    </td>
                    <td>{brl(store.costBrl)}</td>
                    <td>{store.priceBrl > 0 ? brl(store.priceBrl) : '—'}</td>
                    <td className={share !== null && share > ALERT_SHARE ? 'is-alert' : undefined}>
                      {share === null ? '—' : `${Math.round(share * 100)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="admin-ai-costs-note">
        O custo é calculado pelo tamanho de cada conversa e pelo preço de cada IA. Em vermelho, lojas em que a IA passou
        de {Math.round(ALERT_SHARE * 100)}% da mensalidade.
      </p>
    </section>
  );
}
