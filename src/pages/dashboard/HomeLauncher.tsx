import { useMemo, useState } from 'react';
import { Icon } from '../../components/Icon';
import type { StockAlerts } from '../../services/api/client';
import type { AccessSummary } from '../../types';
import { PLAN_NAMES } from '../../config/planos';
import {
  allowedArea,
  entryArea,
  MODULE_GROUPS,
  LISTED_MODULES,
  MODULES,
  searchModules,
  usePinnedModules,
  type ModuleEntry
} from './moduleCatalog';
import { COUNTER_TEXT, type ModuleCounters } from './moduleCounters';

type Props = {
  userId: string;
  firstName: string;
  access: AccessSummary;
  counters: ModuleCounters;
  lowStock: StockAlerts | null;
  onOpen: (entry: ModuleEntry) => void;
  /** Abre a janela de Novidades (o que mudou nas atualizações). */
  onNews?: () => void;
};

function greeting(now = new Date()) {
  const hour = now.getHours();
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}

/** "quinta-feira, 12 de novembro": a data por extenso, como aparece no fechamento do caixa. */
function today(now = new Date()) {
  return now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}

type LiveTile = {
  id: string;
  entry: ModuleEntry;
  value: number;
  label: string;
  action: string;
  /** action: pede uma ação agora; alert: merece atenção; calm: só informa. */
  tone: 'action' | 'alert' | 'calm';
  detail?: string;
};

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/**
 * Tela Início: primeiro o que está acontecendo agora na loja (pedidos esperando, em preparo e o
 * que pede atenção), depois os módulos, nos mesmos grupos do menu lateral.
 */
export function HomeLauncher({ userId, firstName, access, counters, lowStock, onOpen, onNews }: Props) {
  const [query, setQuery] = useState('');
  const { pins, toggle } = usePinnedModules(userId);
  const allowed = (entry: ModuleEntry | undefined): entry is ModuleEntry =>
    Boolean(entry) && allowedArea(access.permissions, entryArea(entry!));
  const byId = (id: string) => MODULES.find((entry) => entry.id === id);

  const visible = useMemo(() => {
    const mine = LISTED_MODULES.filter((entry) => allowedArea(access.permissions, entryArea(entry)));
    return searchModules(mine, query);
  }, [query, access.permissions]);
  const pinned = pins.map(byId).filter(allowed);

  // O que está acontecendo agora. Pedidos aparecem sempre (zero também informa: está tudo em dia);
  // os avisos só aparecem quando há algo a fazer.
  const live: LiveTile[] = [];
  const pdv = byId('pdv');
  const kitchen = [byId('kds'), pdv].find(allowed);
  // Os avisos do dia abrem direto na aba certa (endereços antigos: recuperador e relacionamento).
  const messages = byId('customer-messages');
  const customers = byId('crm-customers');
  const recovery = messages && { ...messages, slug: 'recuperador' };
  const relationship = customers && { ...customers, slug: 'relacionamento' };
  const stock = byId('stock');
  if (counters.waiting !== undefined && allowed(pdv))
    live.push({
      id: 'waiting',
      entry: pdv,
      value: counters.waiting,
      label: plural(counters.waiting, 'pedido aguardando', 'pedidos aguardando'),
      action: 'Abrir o PDV',
      tone: counters.waiting > 0 ? 'action' : 'calm'
    });
  if (counters.preparing !== undefined && kitchen)
    live.push({
      id: 'preparing',
      entry: kitchen,
      value: counters.preparing,
      label: 'em preparo',
      action: kitchen.id === 'kds' ? 'Abrir a cozinha' : 'Abrir o PDV',
      tone: 'calm'
    });
  if (counters.recovery && allowed(recovery))
    live.push({
      id: 'recovery',
      entry: recovery,
      value: counters.recovery,
      label: plural(counters.recovery, 'pedido abandonado no cardápio', 'pedidos abandonados no cardápio'),
      action: 'Recuperar',
      tone: 'alert'
    });
  if (counters.atRisk && allowed(relationship))
    live.push({
      id: 'atRisk',
      entry: relationship,
      value: counters.atRisk,
      label: plural(counters.atRisk, 'cliente em risco de sumir', 'clientes em risco de sumir'),
      action: 'Ver quem são',
      tone: 'alert'
    });
  if (lowStock && lowStock.count > 0 && allowed(stock))
    live.push({
      id: 'lowStock',
      entry: stock,
      value: lowStock.count,
      label: plural(lowStock.count, 'insumo com estoque baixo', 'insumos com estoque baixo'),
      action: 'Ver estoque',
      tone: 'alert',
      detail: `${lowStock.items
        .slice(0, 3)
        .map((item) => item.name)
        .join(', ')}${lowStock.count > 3 ? ' e outros' : ''}`
    });

  const card = (entry: ModuleEntry, keyPrefix = '') => {
    const locked = entry.requires && !access.features.includes(entry.requires);
    const isPinned = pins.includes(entry.id);
    const count = entry.counter ? counters[entry.counter] : undefined;
    // Só o que foge do normal ganha selo: módulo em pausa ou de outro plano. "Disponível" em todos
    // os cartões não informava nada e competia com os números do dia.
    const status = entry.soon
      ? { label: entry.soonLabel ?? 'Em breve', tone: 'soon' }
      : locked
        ? { label: `Plano ${PLAN_NAMES[entry.requires === 'ai' ? 'crm_ai' : 'crm']}`, tone: 'plan' }
        : null;
    return (
      <article
        key={keyPrefix + entry.id}
        className={`home-card${locked ? ' is-locked' : ''}${entry.soon ? ' is-soon' : ''}`}
      >
        <button type="button" className="home-card-open" onClick={() => onOpen(entry)}>
          <span className="home-card-icon" aria-hidden="true">
            <Icon name={entry.icon} />
          </span>
          <span className="home-card-body">
            <span className="home-card-title">
              <strong>{entry.label}</strong>
              {status && <em className={`home-card-status is-${status.tone}`}>{status.label}</em>}
              {count ? (
                <b className="home-card-count" title={COUNTER_TEXT[entry.counter!](count)}>
                  {count > 99 ? '99+' : count}
                  <span className="sr-only"> {COUNTER_TEXT[entry.counter!](count).replace(/^\d+\s*/, '')}</span>
                </b>
              ) : null}
            </span>
            <span className="home-card-text">{entry.description}</span>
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
          <h1>
            {greeting()}, {firstName}
          </h1>
          <p>
            {today()}
            {onNews && (
              <>
                {' · '}
                <button type="button" className="home-news" onClick={onNews}>
                  Novidades
                </button>
              </>
            )}
          </p>
        </div>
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
      </header>

      {!query && live.length > 0 && (
        <section className="home-now" aria-label="Agora na loja">
          {live.map((tile) => (
            <button
              type="button"
              key={tile.id}
              className={`home-now-tile is-${tile.tone}`}
              onClick={() => onOpen(tile.entry)}
            >
              <strong>{tile.value > 999 ? '999+' : tile.value}</strong>
              <span>{tile.label}</span>
              {tile.detail && <small>{tile.detail}</small>}
              <em>{tile.action}</em>
            </button>
          ))}
        </section>
      )}

      {!query && pinned.length > 0 && (
        <section className="home-group is-pinned" aria-label="Fixados">
          <h2>Fixados</h2>
          <div className="home-grid">{pinned.map((entry) => card(entry, 'fixado-'))}</div>
        </section>
      )}
      {MODULE_GROUPS.map((group) => {
        const entries = visible.filter((entry) => entry.group === group.id);
        if (!entries.length) return null;
        return (
          <section key={group.id} className="home-group" aria-label={group.title}>
            <h2>{group.title}</h2>
            <div className="home-grid">{entries.map((entry) => card(entry))}</div>
          </section>
        );
      })}
      {!visible.length && (
        <p className="home-empty ui-empty">
          Nenhum módulo com “{query}”. Tente outro nome, como “caixa”, “cupons” ou “impressora”.
        </p>
      )}
    </section>
  );
}
