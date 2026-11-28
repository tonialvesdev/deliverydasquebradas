import { useState } from 'react';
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
  const { customers, error, replace, remove } = useCrmCustomers();
  const [openId, setOpenId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Partial<Record<LifecycleStage, boolean>>>({});

  return (
    <section
      className={`operations-module store-tool crm crm-board-page${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}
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
      {customers === null && <LoadingRows label="Carregando clientes…" />}
      {customers?.length === 0 && !error && (
        <EmptyState icon="funnel" title="Nenhum cliente ainda.">
          O funil se monta sozinho com os pedidos que têm telefone.
        </EmptyState>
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
