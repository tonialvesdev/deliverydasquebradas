import { useEffect, useState } from 'react';
import type { CrmCustomer } from '../../types';
import {
  AT_RISK_AFTER_DAYS,
  daysAgoText,
  INACTIVE_AFTER_DAYS,
  LIFECYCLE_LABEL,
  whatsappLink,
  type LifecycleStage
} from '../../utils/crm';
import { CustomerDrawer } from './CustomerDrawer';
import { CrmGraficos } from './CrmGraficos';
import { VendasPorPlataforma, type Period } from './VendasPorPlataforma';
import { api } from '../../services/api/client';
import {
  SALES_CHANNEL_LABEL,
  SALES_CHANNELS,
  SOCIAL_CHANNELS,
  type ChannelSales,
  type SalesChannel
} from '../../utils/canalDeVenda';
import { useCrmCustomers } from './CustomersPanel';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const PER_COLUMN = 30;

const COLUMNS: { stage: LifecycleStage; hint: string }[] = [
  { stage: 'first', hint: 'Fez o primeiro pedido há pouco. A segunda compra é a mais difícil.' },
  { stage: 'recurring', hint: `Pediu mais de uma vez e voltou nos últimos ${AT_RISK_AFTER_DAYS} dias.` },
  { stage: 'recovered', hint: `Ficou mais de ${INACTIVE_AFTER_DAYS} dias sem pedir e voltou.` },
  { stage: 'at_risk', hint: `Sem pedir há mais de ${AT_RISK_AFTER_DAYS} dias. Hora de chamar.` },
  { stage: 'inactive', hint: `Sem pedir há mais de ${INACTIVE_AFTER_DAYS} dias.` }
];

/** Mensagem sugerida para quem está escapando (o envio é pelo WhatsApp da loja, sem custo). */
const comebackMessage = (customer: CrmCustomer, businessName: string) =>
  `Oi, ${customer.name.split(/\s+/)[0]}! Aqui é da ${businessName}. Sentimos sua falta por aqui. Que tal pedir hoje?`;

/**
 * CRM · Relacionamento: funil automático do ciclo de vida. O cliente muda de coluna
 * sozinho conforme pede ou deixa de pedir; ninguém precisa arrastar nada.
 */
export function RelationshipPanel({
  businessName,
  onBack,
  embedded = false
}: {
  businessName: string;
  onBack: () => void;
  embedded?: boolean;
}) {
  const { customers: all, error, replace, remove } = useCrmCustomers();
  const [openId, setOpenId] = useState<string | null>(null);
  const [days, setDays] = useState<Period>(30);
  const [sales, setSales] = useState<{ socialTracking: boolean; channels: ChannelSales[] } | null>(null);
  const [origin, setOrigin] = useState<SalesChannel | 'all'>('all');
  // Muda depois de um lançamento do 99Food/iFood: o gráfico soma de novo.
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .crmChannels(days)
      .then((value) => live && setSales(value))
      .catch(() => live && setSales({ socialTracking: false, channels: [] }));
    return () => {
      live = false;
    };
  }, [days, reload]);

  // Filtro por origem: Instagram e Facebook só aparecem com o Pixel no plano (sem ele, não são gravados).
  const origins = SALES_CHANNELS.filter((channel) =>
    SOCIAL_CHANNELS.includes(channel)
      ? Boolean(sales?.socialTracking)
      : Boolean(all?.some((customer) => customer.channels?.includes(channel)))
  );
  const customers = all && origin !== 'all' ? all.filter((customer) => customer.channels?.includes(origin)) : all;
  const [expanded, setExpanded] = useState<Partial<Record<LifecycleStage, boolean>>>({});

  return (
    <section
      className={`operations-module store-tool crm crm-board-page${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>CRM</p>
          <h1>Relacionamento</h1>
          <span>
            O funil do ciclo de vida dos seus clientes, montado sozinho a partir dos pedidos. Foque em quem está em
            risco: trazer de volta custa menos que conquistar um cliente novo.
          </span>
        </header>
      )}

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {all === null && <LoadingRows label="Carregando clientes…" />}
      {all?.length === 0 && !error && (
        <EmptyState icon="funnel" title="Nenhum cliente ainda.">
          O funil se monta sozinho com os pedidos que têm telefone.
        </EmptyState>
      )}

      <VendasPorPlataforma
        data={sales}
        days={days}
        onDays={setDays}
        onChanged={() => setReload((value) => value + 1)}
      />

      {all && all.length > 0 && origins.length > 1 && (
        <div className="crm-origem" role="group" aria-label="Filtrar clientes pela origem dos pedidos">
          <span>Clientes que pediram por</span>
          {(['all', ...origins] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={origin === value ? 'is-active' : undefined}
              aria-pressed={origin === value}
              onClick={() => setOrigin(value)}
            >
              {value === 'all' ? 'Todas as origens' : SALES_CHANNEL_LABEL[value]}
            </button>
          ))}
        </div>
      )}
      {all && all.length > 0 && customers?.length === 0 && (
        <p className="crm-muted">
          Nenhum cliente com pedido por {origin === 'all' ? '' : SALES_CHANNEL_LABEL[origin]} ainda.
        </p>
      )}

      {customers && customers.length > 0 && <CrmGraficos customers={customers} />}

      {customers && customers.length > 0 && (
        <div className="crm-board" role="list" aria-label="Etapas do relacionamento">
          {COLUMNS.map(({ stage, hint }) => {
            const list = customers.filter((customer) => customer.stage === stage);
            const shown = expanded[stage] ? list : list.slice(0, PER_COLUMN);
            const value = list.reduce((sum, customer) => sum + customer.totalSpent, 0);
            const atRisk = stage === 'at_risk' || stage === 'inactive';
            return (
              <section
                key={stage}
                className={`crm-column is-${stage}`}
                role="listitem"
                aria-label={LIFECYCLE_LABEL[stage]}
              >
                <header>
                  <div>
                    <h2>{LIFECYCLE_LABEL[stage]}</h2>
                    <b>{list.length}</b>
                  </div>
                  <small>{hint}</small>
                  <em>{money(value)} já gastos</em>
                </header>
                <div className="crm-column-cards">
                  {list.length === 0 && <p className="crm-muted">Ninguém nesta etapa.</p>}
                  {shown.map((customer) => {
                    const link = atRisk ? whatsappLink(customer.phone, comebackMessage(customer, businessName)) : '';
                    return (
                      <article key={customer.id} className="crm-card">
                        <button type="button" className="crm-card-open" onClick={() => setOpenId(customer.id)}>
                          <strong>{customer.name}</strong>
                          <small>Último pedido {daysAgoText(customer.daysSinceLast)}</small>
                          <span>
                            {customer.totalOrders} {customer.totalOrders === 1 ? 'pedido' : 'pedidos'} ·{' '}
                            {money(customer.totalSpent)}
                          </span>
                        </button>
                        {link && (
                          <a className="crm-card-whatsapp" href={link} target="_blank" rel="noreferrer">
                            Chamar no WhatsApp
                          </a>
                        )}
                      </article>
                    );
                  })}
                  {list.length > PER_COLUMN && !expanded[stage] && (
                    <button
                      type="button"
                      className="crm-more"
                      onClick={() => setExpanded((current) => ({ ...current, [stage]: true }))}
                    >
                      Mostrar mais {list.length - PER_COLUMN}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {openId && (
        <CustomerDrawer
          customerId={openId}
          businessName={businessName}
          onClose={() => setOpenId(null)}
          onSaved={replace}
          onRemoved={remove}
        />
      )}
    </section>
  );
}
