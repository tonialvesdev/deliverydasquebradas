import { useMemo, useState } from 'react';
import { Icon } from '../../components/Icon';
import type { StockAlerts } from '../../services/api/client';
import type { AccessSummary } from '../../types';
import { PLAN_NAMES } from '../../config/planos';
import {
  allowedArea,
  entryArea,
  MODULE_GROUPS,
  MODULES,
  searchModules,
  usePinnedModules,
  type ModuleEntry
} from './moduleCatalog';
import { COUNTER_TEXT, type ModuleCounters } from './moduleCounters';

type Props = {
  userId: string;
  firstName: string;
  businessName: string;
  access: AccessSummary;
  counters: ModuleCounters;
  lowStock: StockAlerts | null;
  onOpen: (entry: ModuleEntry) => void;
  onOpenMenu: () => void;
};

function greeting(now = new Date()) {
  const hour = now.getHours();
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Tela Início: todos os módulos em cartões, com busca, fixados e números do dia. */
export function HomeLauncher({
  userId,
  firstName,
  businessName,
  access,
  counters,
  lowStock,
  onOpen,
  onOpenMenu
}: Props) {
  const [query, setQuery] = useState('');
  const { pins, toggle } = usePinnedModules(userId);
  const stockEntry = MODULES.find((entry) => entry.id === 'stock');

  const visible = useMemo(() => {
    const mine = MODULES.filter((entry) => allowedArea(access.permissions, entryArea(entry)));
    return searchModules(mine, query);
  }, [query, access.permissions]);
  const pinned = pins
    .map((id) => MODULES.find((entry) => entry.id === id))
    .filter((entry): entry is ModuleEntry => Boolean(entry) && allowedArea(access.permissions, entryArea(entry!)));

  const card = (entry: ModuleEntry, keyPrefix = '') => {
    const locked = entry.requires && !access.features.includes(entry.requires);
    const isPinned = pins.includes(entry.id);
    const count = entry.counter ? counters[entry.counter] : undefined;
    const status = entry.soon
      ? { label: entry.soonLabel ?? 'Em breve', tone: 'soon' }
      : locked
        ? { label: `Plano ${PLAN_NAMES[entry.requires === 'ai' ? 'crm_ai' : 'crm']}`, tone: 'plan' }
        : { label: 'Disponível', tone: 'ok' };
    return (
      <article
        key={keyPrefix + entry.id}
        className={`home-card${locked ? ' is-locked' : ''}${entry.soon ? ' is-soon' : ''}`}
        style={{ '--card-color': entry.color } as React.CSSProperties}
      >
        <button type="button" className="home-card-open" onClick={() => onOpen(entry)}>
          <span className="home-card-icon" aria-hidden="true">
            <Icon name={entry.icon} />
          </span>
          <strong>{entry.label}</strong>
          <span className="home-card-text">{entry.description}</span>
          <span className="home-card-footer">
            <em className={`home-card-status is-${status.tone}`}>{status.label}</em>
            {count ? <b className="home-card-count">{COUNTER_TEXT[entry.counter!](count)}</b> : null}
          </span>
        </button>
        <button
          type="button"
          className={`home-card-pin${isPinned ? ' is-pinned' : ''}`}
          onClick={() => toggle(entry.id)}
          aria-pressed={isPinned}
          aria-label={isPinned ? `Desafixar ${entry.label}` : `Fixar ${entry.label}`}
          title={isPinned ? 'Desafixar' : 'Fixar no topo e no menu'}
        >
          <Icon name="pushpin" />
        </button>
      </article>
    );
  };

  return (
    <section className="home-launcher">
      <header className="home-header">
        <div>
          <p className="eyebrow">{businessName}</p>
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p>Tudo o que o MaisPedidos faz, num lugar só. Fixe os módulos que você mais usa.</p>
        </div>
        <button type="button" className="nav-toggle" onClick={onOpenMenu}>
          <span aria-hidden="true">
            <Icon name="menu" />
          </span>{' '}
          Menu
        </button>
      </header>
      {lowStock && lowStock.count > 0 && stockEntry && (
        <button type="button" className="home-stock-alert" onClick={() => onOpen(stockEntry)}>
          <span aria-hidden="true">
            <Icon name="inbox" />
          </span>
          <span>
            <strong>
              {lowStock.count === 1 ? '1 insumo com estoque baixo' : `${lowStock.count} insumos com estoque baixo`}
            </strong>
            <small>
              {lowStock.items
                .slice(0, 4)
                .map((item) => item.name)
                .join(', ')}
              {lowStock.count > 4 ? ' e outros' : ''}
            </small>
          </span>
          <em>Ver estoque ›</em>
        </button>
      )}
      <label className="home-search">
        <span aria-hidden="true">
          <Icon name="search" />
        </span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Procurar módulo…"
          aria-label="Procurar módulo"
        />
      </label>

      {!query && pinned.length > 0 && (
        <section className="home-group is-pinned" aria-label="Fixados">
          <h2>Fixados</h2>
          <div className="home-grid">{pinned.map((entry) => card(entry, 'fixado-'))}</div>
        </section>
      )}
      {MODULE_GROUPS.map((group) => {
        const entries = visible.filter((entry) => entry.group === group);
        if (!entries.length) return null;
        return (
          <section key={group} className="home-group" aria-label={group}>
            <h2>{group}</h2>
            <div className="home-grid">{entries.map((entry) => card(entry))}</div>
          </section>
        );
      })}
      {!visible.length && <p className="home-empty">Nenhum módulo com “{query}”.</p>}
    </section>
  );
}
