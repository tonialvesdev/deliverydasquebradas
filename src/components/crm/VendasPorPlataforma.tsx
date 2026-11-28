import { SALES_CHANNEL_LABEL, type ChannelSales } from '../../utils/canalDeVenda';
import { LancarVendasPlataforma } from './LancarVendasPlataforma';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const plural = (count: number) => `${count} pedido${count === 1 ? '' : 's'}`;
export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

/**
 * Quanto a loja vendeu em cada plataforma no período: barras deitadas, do mesmo tamanho para o mesmo
 * valor, com o número escrito ao lado (não depende da cor). Conta até os pedidos sem telefone (iFood).
 */
export function VendasPorPlataforma({
  data,
  days,
  onDays,
  onChanged
}: {
  data: { socialTracking: boolean; channels: ChannelSales[] } | null;
  days: Period;
  onDays: (days: Period) => void;
  onChanged: () => void;
}) {
  const channels = data?.channels ?? [];
  const total = channels.reduce((sum, item) => sum + item.revenue, 0);
  const totalOrders = channels.reduce((sum, item) => sum + item.orders, 0);
  const max = Math.max(1, ...channels.map((item) => item.revenue));
  const hasApps = channels.some((item) => item.channel === 'ifood' || item.channel === '99food');

  return (
    <figure className="crm-chart crm-plataformas">
      <figcaption>
        <strong>Vendas por plataforma</strong>
        <span>
          {data
            ? `${money(total)} em ${plural(totalOrders)} nos últimos ${days} dias.`
            : 'Somando os pedidos de cada lugar…'}
        </span>
      </figcaption>
      <div className="crm-periodo" role="group" aria-label="Período">
        {PERIODS.map((value) => (
          <button
            key={value}
            type="button"
            className={value === days ? 'is-active' : undefined}
            aria-pressed={value === days}
            onClick={() => onDays(value)}
          >
            {value} dias
          </button>
        ))}
      </div>
      {data && channels.length === 0 && <p className="crm-muted">Nenhuma venda nesse período.</p>}
      {channels.length > 0 && (
        <ul className="crm-plataformas-bars">
          {channels.map((item) => {
            const share = total ? Math.round((item.revenue / total) * 100) : 0;
            const tip = `${SALES_CHANNEL_LABEL[item.channel]}: ${money(item.revenue)} em ${plural(item.orders)} (${share}%)`;
            return (
              <li key={item.channel} title={tip} aria-label={tip}>
                <span className="crm-plataformas-name">{SALES_CHANNEL_LABEL[item.channel]}</span>
                <span className="crm-plataformas-track" aria-hidden="true">
                  <i style={{ width: `${Math.max(1.5, (item.revenue / max) * 100)}%` }} />
                </span>
                <span className="crm-plataformas-value">
                  <strong>{money(item.revenue)}</strong>
                  <small>
                    {plural(item.orders)} · {share}%
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {data && (!data.socialTracking || !hasApps) && (
        <ul className="crm-plataformas-hints">
          {!data.socialTracking && (
            <li>
              Com o Pixel da Meta no plano, os pedidos de quem chega pelo Instagram e pelo Facebook aparecem separados
              aqui. Sem ele, entram como cardápio digital.
            </li>
          )}
          {!hasApps && (
            <li>
              As vendas do iFood entram sozinhas com a integração (Integrações → iFood), sem virar comanda. As do
              99Food: use &quot;Lançar vendas do 99Food ou iFood&quot; com os números do relatório do app.
            </li>
          )}
        </ul>
      )}
      <LancarVendasPlataforma onChanged={onChanged} />
    </figure>
  );
}
