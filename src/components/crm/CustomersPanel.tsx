import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../services/api/client';
import type { CrmCustomer } from '../../types';
import {
  AT_RISK_AFTER_DAYS,
  daysAgoText,
  INACTIVE_AFTER_DAYS,
  LIFECYCLE_LABEL,
  phoneDigits,
  type LifecycleStage
} from '../../utils/crm';
import { CustomerDrawer } from './CustomerDrawer';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';
import { useFlip } from '../../utils/transicoes';
import { lazyNamed } from '../../utils/lazyNamed';
import { useModuleTab } from '../ModuleTabs';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const comparable = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
const STAGES: LifecycleStage[] = ['first', 'recurring', 'recovered', 'at_risk', 'inactive'];
type Sort = 'recent' | 'spent' | 'orders';

/** Clientes da loja carregados do CRM, compartilhados pelas telas Clientes e Relacionamento. */
type OrderRange = 'all' | 'one' | 'few' | 'five' | 'ten';
const ORDER_RANGES: { id: OrderRange; label: string }[] = [
  { id: 'all', label: 'Qualquer nº de pedidos' },
  { id: 'one', label: 'Só 1 pedido' },
  { id: 'few', label: '2 a 4 pedidos' },
  { id: 'five', label: '5 pedidos ou mais' },
  { id: 'ten', label: '10 pedidos ou mais' }
];
const inOrderRange = (orders: number, range: OrderRange) =>
  range === 'all' ||
  (range === 'one' && orders === 1) ||
  (range === 'few' && orders >= 2 && orders <= 4) ||
  (range === 'five' && orders >= 5) ||
  (range === 'ten' && orders >= 10);

export function useCrmCustomers() {
  const [customers, setCustomers] = useState<CrmCustomer[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api
      .crmCustomers()
      .then((value) => {
        if (active) setCustomers(value);
      })
      .catch((reason) => {
        if (!active) return;
        setCustomers([]);
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os clientes.');
      });
    return () => {
      active = false;
    };
  }, []);
  const replace = (customer: CrmCustomer) =>
    setCustomers((current) => current?.map((item) => (item.id === customer.id ? customer : item)) ?? current);
  const remove = (id: string) => setCustomers((current) => current?.filter((item) => item.id !== id) ?? current);
  return { customers, error, replace, remove };
}

/** CRM · Clientes: base de clientes com etapa, busca, filtros e ficha. */
// O quadro por etapa (antiga tela Relacionamento), baixado só quando alguém o abre.
const RelationshipPanel = lazyNamed(() => import('./RelationshipPanel'), 'RelationshipPanel');

export function CustomersPanel({ businessName, onBack }: { businessName: string; onBack: () => void }) {
  const { customers, error, replace, remove } = useCrmCustomers();
  // Lista (busca, filtros e ficha) ou quadro por etapa: os mesmos clientes, duas formas de ver.
  const [view, setView] = useModuleTab('clientes', ['lista', 'quadro'] as const, 'lista');
  const [stage, setStage] = useState<LifecycleStage | 'all'>('all');
  const [tag, setTag] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  /** Quantos pedidos o cliente fez na loja: todos, só 1, 2 a 4, 5 ou mais, 10 ou mais. */
  const [orderRange, setOrderRange] = useState<OrderRange>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        STAGES.map((item) => [item, (customers ?? []).filter((customer) => customer.stage === item).length])
      ) as Record<LifecycleStage, number>,
    [customers]
  );
  const allTags = useMemo(
    () =>
      [...new Set((customers ?? []).flatMap((customer) => customer.tags))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [customers]
  );
  const visible = useMemo(() => {
    const term = comparable(search.trim());
    const digits = phoneDigits(search);
    return (customers ?? [])
      .filter((customer) => stage === 'all' || customer.stage === stage)
      .filter((customer) => !tag || customer.tags.includes(tag))
      .filter((customer) => inOrderRange(customer.totalOrders, orderRange))
      .filter(
        (customer) =>
          !term ||
          comparable(customer.name).includes(term) ||
          (digits.length >= 3 && phoneDigits(customer.phone).includes(digits)) ||
          customer.tags.some((item) => comparable(item).includes(term))
      )
      .sort((a, b) =>
        sort === 'spent'
          ? b.totalSpent - a.totalSpent
          : sort === 'orders'
            ? b.totalOrders - a.totalOrders
            : b.lastOrderAt.localeCompare(a.lastOrderAt)
      );
  }, [customers, search, sort, stage, tag, orderRange]);
  // Ao filtrar ou reordenar, as linhas deslizam até o lugar novo e as que entram aparecem.
  const rowsRef = useRef<HTMLTableSectionElement>(null);
  useFlip(rowsRef, (row) => row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' }));

  const total = customers?.length ?? 0;
  const returning = total ? Math.round(((counts.recurring + counts.recovered) / total) * 100) : 0;

  return (
    <section
      className="operations-module store-tool crm"
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>CRM</p>
        <h1>Clientes</h1>
        <span>
          Todos que já pediram, com a etapa de cada um. Abra a ficha para ver o histórico, chamar no WhatsApp e anotar
          preferências.
        </span>
      </header>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      <div className="store-tool-metrics">
        <article>
          <span>Clientes</span>
          <strong>{total}</strong>
        </article>
        <article>
          <span>Voltam a pedir</span>
          <strong>{returning}%</strong>
          <small>recorrentes e recuperados</small>
        </article>
        <article>
          <span>Em risco</span>
          <strong>{counts.at_risk ?? 0}</strong>
          <small>sem pedir há mais de {AT_RISK_AFTER_DAYS} dias</small>
        </article>
        <article>
          <span>Inativos</span>
          <strong>{counts.inactive ?? 0}</strong>
          <small>sem pedir há mais de {INACTIVE_AFTER_DAYS} dias</small>
        </article>
      </div>

      <div className="store-tool-tabs customers-view" role="tablist" aria-label="Ver os clientes em">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'lista'}
          className={view === 'lista' ? 'active' : ''}
          onClick={() => setView('lista')}
        >
          Lista
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'quadro'}
          className={view === 'quadro' ? 'active' : ''}
          onClick={() => setView('quadro')}
        >
          Quadro por etapa
        </button>
      </div>

      {view === 'quadro' ? (
        <Suspense fallback={<LoadingRows label="Carregando o quadro…" />}>
          <RelationshipPanel businessName={businessName} onBack={onBack} embedded />
        </Suspense>
      ) : (
        <>
          <div className="crm-filters">
            <div className="store-tool-periods" role="group" aria-label="Filtrar por etapa">
              <button type="button" className={stage === 'all' ? 'active' : ''} onClick={() => setStage('all')}>
                Todos <b>{total}</b>
              </button>
              {STAGES.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={stage === item ? 'active' : ''}
                  onClick={() => setStage(item)}
                >
                  {LIFECYCLE_LABEL[item]} <b>{counts[item] ?? 0}</b>
                </button>
              ))}
            </div>
            <div className="crm-search">
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nome, telefone ou etiqueta"
                aria-label="Buscar cliente"
              />
              {allTags.length > 0 && (
                <select value={tag} onChange={(event) => setTag(event.target.value)} aria-label="Filtrar por etiqueta">
                  <option value="">Todas as etiquetas</option>
                  {allTags.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={orderRange}
                onChange={(event) => setOrderRange(event.target.value as OrderRange)}
                aria-label="Filtrar pelo número de pedidos"
              >
                {ORDER_RANGES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} aria-label="Ordenar">
                <option value="recent">Pedido mais recente</option>
                <option value="spent">Quem mais gastou</option>
                <option value="orders">Mais pedidos</option>
              </select>
            </div>
          </div>

          {customers === null && <LoadingRows label="Carregando clientes…" />}
          {customers?.length === 0 && !error && (
            <EmptyState icon="users" title="Nenhum cliente ainda.">
              Cada pedido com telefone (cardápio digital, PDV ou WhatsApp) cria ou atualiza o cliente aqui.
            </EmptyState>
          )}
          {customers && customers.length > 0 && visible.length === 0 && (
            <EmptyState icon="search" title="Nenhum cliente com esses filtros." compact />
          )}

          {visible.length > 0 && (
            <div className="store-tool-table-wrap">
              <table className="store-tool-table crm-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Etapa</th>
                    <th>Pedidos</th>
                    <th>Total gasto</th>
                    <th>Último pedido</th>
                  </tr>
                </thead>
                <tbody ref={rowsRef}>
                  {visible.map((customer) => (
                    <tr
                      key={customer.id}
                      data-flip={customer.id}
                      tabIndex={0}
                      onClick={() => setOpenId(customer.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') setOpenId(customer.id);
                      }}
                    >
                      <td>
                        <strong>{customer.name}</strong>
                        <small>{customer.phone}</small>
                        {customer.tags.length > 0 && (
                          <span className="crm-row-tags">
                            {customer.tags.slice(0, 3).map((item) => (
                              <i key={item}>{item}</i>
                            ))}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`crm-stage is-${customer.stage}`}>{LIFECYCLE_LABEL[customer.stage]}</span>
                      </td>
                      <td>{customer.totalOrders}</td>
                      <td>{money(customer.totalSpent)}</td>
                      <td>{daysAgoText(customer.daysSinceLast)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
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
