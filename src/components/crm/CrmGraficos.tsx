import { useState } from 'react';
import type { CrmCustomer } from '../../types';
import { LIFECYCLE_LABEL, type LifecycleStage } from '../../utils/crm';

/** Ordem fixa das fatias (a cor segue a etapa, nunca a posição no ranking). */
const STAGES: LifecycleStage[] = ['first', 'recurring', 'recovered', 'at_risk', 'inactive'];

/** Faixas de "dias desde o último pedido", na ordem natural (as barras de som). */
const BUCKETS: { label: string; short: string; from: number; to: number }[] = [
  { label: 'Até 7 dias', short: '0–7', from: 0, to: 7 },
  { label: '8 a 15 dias', short: '8–15', from: 8, to: 15 },
  { label: '16 a 30 dias', short: '16–30', from: 16, to: 30 },
  { label: '31 a 45 dias', short: '31–45', from: 31, to: 45 },
  { label: '46 a 60 dias', short: '46–60', from: 46, to: 60 },
  { label: '61 a 90 dias', short: '61–90', from: 61, to: 90 },
  { label: 'Mais de 90 dias', short: '90+', from: 91, to: Infinity }
];
const LEDS = 12;

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const plural = (count: number) => `${count} cliente${count === 1 ? '' : 's'}`;

/** Pizza (rosca) das etapas do relacionamento. */
function PizzaEtapas({ customers }: { customers: CrmCustomer[] }) {
  const [active, setActive] = useState<LifecycleStage | null>(null);
  const total = customers.length;
  const counts = STAGES.map((stage) => ({ stage, count: customers.filter((item) => item.stage === stage).length }));
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  // 2px de folga entre as fatias (só quando há mais de uma).
  const gap = counts.filter((item) => item.count > 0).length > 1 ? 2 : 0;
  let offset = 0;
  const focused = counts.find((item) => item.stage === active);

  return (
    <figure className="crm-chart crm-pizza">
      <figcaption>
        <strong>Clientes por etapa</strong>
        <span>Como sua base está dividida hoje.</span>
      </figcaption>
      <div className="crm-pizza-body">
        <svg viewBox="0 0 180 180" role="img" aria-label="Pizza dos clientes por etapa">
          <circle className="crm-pizza-track" cx="90" cy="90" r={radius} />
          {/* Começa no topo (12 h), no sentido do relógio. */}
          <g transform="rotate(-90 90 90)">
            {counts.map(({ stage, count }) => {
              if (!count) return null;
              const length = (count / total) * circumference;
              const dash = Math.max(length - gap, 0.5);
              const slice = (
                <circle
                  key={stage}
                  className={`crm-pizza-slice is-${stage}${active && active !== stage ? ' is-dim' : ''}`}
                  cx="90"
                  cy="90"
                  r={radius}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                  tabIndex={0}
                  aria-label={`${LIFECYCLE_LABEL[stage]}: ${plural(count)} (${percent(count, total)}%)`}
                  onMouseEnter={() => setActive(stage)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(stage)}
                  onBlur={() => setActive(null)}
                >
                  <title>{`${LIFECYCLE_LABEL[stage]}: ${plural(count)} (${percent(count, total)}%)`}</title>
                </circle>
              );
              offset += length;
              return slice;
            })}
          </g>
          <text x="90" y="86" textAnchor="middle" className="crm-pizza-number">
            {focused ? focused.count : total}
          </text>
          <text x="90" y="106" textAnchor="middle" className="crm-pizza-caption">
            {focused ? `${percent(focused.count, total)}% ${LIFECYCLE_LABEL[focused.stage].toLowerCase()}` : 'clientes'}
          </text>
        </svg>
        <ul className="crm-pizza-legend">
          {counts.map(({ stage, count }) => (
            <li
              key={stage}
              className={active && active !== stage ? 'is-dim' : undefined}
              onMouseEnter={() => count && setActive(stage)}
              onMouseLeave={() => setActive(null)}
            >
              <i className={`crm-swatch is-${stage}`} aria-hidden="true" />
              <span>{LIFECYCLE_LABEL[stage]}</span>
              <strong>{count}</strong>
              <small>{percent(count, total)}%</small>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** Barras de som: quantos clientes estão em cada faixa de dias sem pedir. */
function BarrasDeSom({ customers }: { customers: CrmCustomer[] }) {
  const counts = BUCKETS.map((bucket) => ({
    ...bucket,
    count: customers.filter(
      (item) => item.daysSinceLast !== null && item.daysSinceLast >= bucket.from && item.daysSinceLast <= bucket.to
    ).length
  }));
  const max = Math.max(1, ...counts.map((item) => item.count));

  return (
    <figure className="crm-chart crm-som">
      <figcaption>
        <strong>Dias desde o último pedido</strong>
        <span>Quanto mais à direita, mais tempo sem pedir: são os clientes para chamar de volta.</span>
      </figcaption>
      <div className="crm-som-bars" role="img" aria-label="Barras de clientes por dias desde o último pedido">
        {counts.map((bucket, column) => {
          const lit = bucket.count ? Math.max(1, Math.round((bucket.count / max) * LEDS)) : 0;
          const tip = `${bucket.label}: ${plural(bucket.count)}`;
          return (
            <div key={bucket.short} className="crm-som-col" title={tip} aria-label={tip}>
              <span className="crm-som-value">{bucket.count}</span>
              <div className="crm-som-leds" style={{ ['--col' as string]: column }}>
                {Array.from({ length: LEDS }, (_, index) => (
                  <i
                    key={index}
                    className={index < lit ? 'is-on' : undefined}
                    style={{ ['--led' as string]: index }}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="crm-som-label">{bucket.short}</span>
            </div>
          );
        })}
      </div>
      <small className="crm-som-unit">dias</small>
    </figure>
  );
}

/** Resumo do CRM em gráficos, montado sozinho com os pedidos que têm telefone (o iFood não manda o do cliente). */
export function CrmGraficos({ customers }: { customers: CrmCustomer[] }) {
  return (
    <section className="crm-charts" aria-label="Resumo dos clientes em gráficos">
      <PizzaEtapas customers={customers} />
      <BarrasDeSom customers={customers} />
      <details className="crm-charts-table">
        <summary>Ver em tabela</summary>
        <table>
          <caption>Clientes por etapa</caption>
          <tbody>
            {STAGES.map((stage) => {
              const count = customers.filter((item) => item.stage === stage).length;
              return (
                <tr key={stage}>
                  <th scope="row">{LIFECYCLE_LABEL[stage]}</th>
                  <td>{count}</td>
                  <td>{percent(count, customers.length)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <table>
          <caption>Dias desde o último pedido</caption>
          <tbody>
            {BUCKETS.map((bucket) => (
              <tr key={bucket.short}>
                <th scope="row">{bucket.label}</th>
                <td>
                  {
                    customers.filter(
                      (item) =>
                        item.daysSinceLast !== null &&
                        item.daysSinceLast >= bucket.from &&
                        item.daysSinceLast <= bucket.to
                    ).length
                  }
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
