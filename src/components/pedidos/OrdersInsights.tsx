import type { CoherenceIssue, OrdersInsights } from '../../types';

const numero = (valor: number) => new Intl.NumberFormat('pt-BR').format(valor);
const moeda = (valor: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(valor);

/**
 * Avisos sobre dados que não fecham entre si.
 * Ficam antes de qualquer análise: se o número está errado, a recomendação
 * aponta para o gargalo errado.
 */
export function CoherenceWarnings({ issues }: { issues: CoherenceIssue[] }) {
  if (issues.length === 0) return null;
  const erros = issues.filter((problema) => problema.severity === 'erro').length;

  return (
    <section className={`warnings ${erros > 0 ? 'has-error' : ''}`} aria-label="Conferência dos dados informados">
      <header>
        <div>
          <p className="eyebrow">Conferência dos seus dados</p>
          <h2>{erros > 0 ? 'Encontramos uma incoerência nos números' : 'Vale conferir alguns pontos'}</h2>
        </div>
        <span className="warnings-count">{issues.length}</span>
      </header>
      <ul>
        {issues.map((problema, indice) => (
          <li key={`${problema.message}-${indice}`} className={problema.severity}>
            <span className="warnings-tag">{problema.severity === 'erro' ? 'corrigir' : 'atenção'}</span>
            <div>
              <p>{problema.message}</p>
              {problema.suggestion && <small>{problema.suggestion}</small>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * O que os pedidos reais mostram e o dono não vê sozinho:
 * dia forte, dia fraco, horário de pico, concentração de canal e recompra.
 */
export function OrdersInsightsPanel({ orders }: { orders: OrdersInsights }) {
  const maior = Math.max(...orders.weekdays.map((dia) => dia.orders), 1);
  const destaque = (dia: number) =>
    dia === orders.busiest.weekday ? 'is-best' : dia === orders.quietest.weekday ? 'is-worst' : '';

  return (
    <section id="pedidos" className="orders-section" aria-label="Leitura dos seus pedidos">
      <p className="eyebrow">O que os seus pedidos mostram</p>
      <h2>Os padrões que passam despercebidos no dia a dia.</h2>
      <p className="orders-period">
        Base: {numero(orders.totalOrders)} pedidos entregues entre {orders.from.split('-').reverse().join('/')} e{' '}
        {orders.to.split('-').reverse().join('/')} ({orders.days} dias).
      </p>

      <div className="orders-grid">
        <article className="orders-card">
          <header>
            <span className="orders-label">Dia mais forte</span>
            <strong>{orders.busiest.label}</strong>
            <small>
              {orders.busiest.share}% dos pedidos · índice {orders.busiest.index}
            </small>
          </header>
        </article>
        <article className="orders-card is-quiet">
          <header>
            <span className="orders-label">Dia mais fraco</span>
            <strong>{orders.quietest.label}</strong>
            <small>
              {orders.quietest.share}% dos pedidos · índice {orders.quietest.index}
            </small>
          </header>
        </article>
        <article className="orders-card">
          <header>
            <span className="orders-label">Horário de pico</span>
            <strong>{orders.peakHour}</strong>
            <small>{orders.peakHourShare}% dos pedidos do período</small>
          </header>
        </article>
        <article className="orders-card">
          <header>
            <span className="orders-label">Recompra</span>
            <strong>{orders.returningRate}%</strong>
            <small>
              {numero(orders.returningCustomers)} de {numero(orders.totalCustomers)} clientes pediram 2+ vezes
            </small>
          </header>
        </article>
      </div>

      <div className="orders-split">
        <article className="orders-chart">
          <h3>Pedidos por dia da semana</h3>
          <ul>
            {orders.weekdays.map((dia) => (
              <li key={dia.weekday} className={destaque(dia.weekday)}>
                <span className="orders-day">{dia.label}</span>
                <span className="orders-bar">
                  <i style={{ width: `${Math.round((dia.orders / maior) * 100)}%` }} />
                </span>
                <span className="orders-value">{dia.share}%</span>
                <span className="orders-abs">{numero(dia.orders)}</span>
              </li>
            ))}
          </ul>
          <p className="orders-hint">
            {orders.quietest.label} fica{' '}
            {Math.round((orders.busiest.orders / Math.max(1, orders.quietest.orders) - 1) * 100)}% abaixo de{' '}
            {orders.busiest.label}.
          </p>
        </article>

        <div className="orders-side">
          <article className="orders-card is-plain">
            <span className="orders-label">Ticket real nos pedidos</span>
            <strong>{moeda(orders.averageTicket)}</strong>
            <small>
              {numero(orders.ordersPerDay)} pedidos por dia em {orders.days} dias
            </small>
          </article>
          <article className="orders-card is-plain">
            <span className="orders-label">Períodos</span>
            <strong>Almoço {orders.lunchShare}%</strong>
            <small>Jantar responde por {orders.dinnerShare}% dos pedidos</small>
          </article>
          <article className="orders-card is-plain">
            <span className="orders-label">Canais</span>
            <ul className="orders-channels">
              {orders.channels.map((canal) => (
                <li key={canal.channel}>
                  <span>{canal.channel}</span>
                  <b>{canal.share}%</b>
                </li>
              ))}
            </ul>
            {orders.mainChannelShare >= 60 && (
              <small>{orders.mainChannelShare}% dos pedidos dependem de um único canal.</small>
            )}
          </article>
        </div>
      </div>

      {orders.lowVolume && (
        <p className="orders-warning" role="status">
          Com {orders.totalOrders} pedidos no período, a leitura de dias e horários ainda é imprecisa. A partir de ~60
          pedidos os padrões ficam confiáveis.
        </p>
      )}
    </section>
  );
}
