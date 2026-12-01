import { StatusDaLoja } from './StatusDaLoja';
import { EQUIPE_IA } from '../../config/recursos';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { StoreSwitcher } from '../../components/lojas/StoreSwitcher';
import { useNavigate } from 'react-router-dom';
import { Logo } from '../../components/ui';
import { Icon } from '../../components/Icon';
import type { AgentId, DashboardData } from '../../types';
import { daysLeft, PLAN_NAMES } from '../../config/planos';
import {
  allowedArea,
  entryArea,
  MODULE_GROUPS,
  LISTED_MODULES,
  MODULES,
  ORDERS_INSIGHTS_ENTRY,
  usePinnedModules,
  type ModuleEntry
} from './moduleCatalog';
import type { ModuleCounters } from './moduleCounters';
import { AgentAvatar, ProfileAvatar } from './Avatars';

type Props = {
  data: DashboardData;
  initials: string;
  /** Há pedidos importados: libera o atalho "Seus pedidos". */
  hasOrders: boolean;
  /** Módulo do catálogo aberto agora (para marcar no menu), ou null no Início e na conta. */
  activeId: string | null;
  homeActive: boolean;
  selectedAgentId: AgentId | null;
  aiTeamOpen: boolean;
  accountOpen: boolean;
  counters: ModuleCounters;
  /** Menu recolhido: só os ícones (telas médias e grandes). */
  compact: boolean;
  onToggleCompact: () => void;
  onOpenSearch: () => void;
  onToggleAiTeam: () => void;
  onToggleAccount: () => void;
  onOpenAgent: (agentId: AgentId) => void;
  onGoHome: () => void;
  onOpenModuleEntry: (entry: ModuleEntry) => void;
  onOpenPlans: () => void;
  onEditFromAccount: () => void;
  onLeave: () => void;
};

/** Resumo curto do plano para o atalho do menu. */
function sidebarPlan(access: DashboardData['access']) {
  if (!access.enforced) return { label: 'Conheça os planos', tone: 'info' };
  if (access.planStatus === 'trial' && access.trialEndsAt) {
    const left = daysLeft(access.trialEndsAt);
    return { label: `Teste grátis · ${left === 1 ? '1 dia' : `${left} dias`}`, tone: left <= 3 ? 'warn' : 'info' };
  }
  if (access.plan) return { label: `Plano ${PLAN_NAMES[access.plan]}`, tone: 'ok' };
  return { label: 'Sem plano ativo', tone: 'danger' };
}

// v2: o padrão mudou (menu mais curto); todos recomeçam do novo padrão uma vez e a escolha volta a ser lembrada.
const collapsedKey = (userId: string) => `deliverydq:menu-recolhido-v2:${userId}`;
/**
 * Menu mais curto: abertas só as seções do dia a dia (Operação e Cardápio e vendas). A seção da tela aberta
 * aparece sempre, e o que a pessoa abrir ou fechar fica lembrado.
 */
const COLLAPSED_BY_DEFAULT = ['clientes', 'analises', 'configuracoes'];

/** Grupos do menu que a pessoa fechou (neste navegador). */
function useCollapsedGroups(userId: string) {
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem(collapsedKey(userId));
      if (saved === null) return COLLAPSED_BY_DEFAULT;
      const value = JSON.parse(saved);
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : COLLAPSED_BY_DEFAULT;
    } catch {
      return COLLAPSED_BY_DEFAULT;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(collapsedKey(userId), JSON.stringify(collapsed));
    } catch {
      /* sem armazenamento: só nesta tela */
    }
  }, [collapsed, userId]);
  const toggle = useCallback(
    (id: string) =>
      setCollapsed((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id])),
    []
  );
  return { collapsed, toggle };
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Menu lateral: Início, busca, módulos agrupados (os mesmos grupos do Início), equipe de IA e conta. */
export function DashboardSidebar(props: Props) {
  const {
    data,
    initials,
    hasOrders,
    activeId,
    homeActive,
    selectedAgentId,
    aiTeamOpen,
    accountOpen,
    counters,
    compact,
    onToggleCompact,
    onOpenSearch,
    onToggleAiTeam,
    onToggleAccount,
    onOpenAgent: openAgent,
    onGoHome,
    onOpenModuleEntry,
    onOpenPlans,
    onEditFromAccount: editFromAccount,
    onLeave: leaveAccount
  } = props;
  const { access } = data;
  const navigate = useNavigate();
  const allowed = (area: string) => allowedArea(access.permissions, area);
  // App desktop: versão instalada e "Verificar atualizações" (o próprio app mostra a resposta).
  const desktopUpdates = typeof window !== 'undefined' && Boolean(window.deliverydqDesktop?.verificarAtualizacoes);
  const [appVersion, setAppVersion] = useState('');
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  useEffect(() => {
    void window.deliverydqDesktop
      ?.versao?.()
      .then(setAppVersion)
      .catch(() => undefined);
  }, []);
  const checkUpdates = async () => {
    setCheckingUpdates(true);
    await window.deliverydqDesktop?.verificarAtualizacoes?.().catch(() => undefined);
    setCheckingUpdates(false);
  };
  const planChip = sidebarPlan(access);
  const { pins } = usePinnedModules(data.user.id);
  const { collapsed, toggle: toggleGroup } = useCollapsedGroups(data.user.id);
  const visibleEntry = (entry: ModuleEntry | undefined): entry is ModuleEntry =>
    Boolean(entry) && !entry!.soon && !entry!.hidden && allowed(entryArea(entry!));
  const pinned = pins.map((id) => MODULES.find((entry) => entry.id === id)).filter(visibleEntry);

  /** Os agentes aparecem logo abaixo do botão "Equipe de IA", que abre e fecha a lista. */
  const agentsList = () =>
    EQUIPE_IA && allowed('equipe') ? (
      <section
        id="sidebar-ai-agents"
        className={`sidebar-ai-team ${aiTeamOpen ? 'is-open' : ''}`}
        aria-label="Equipe de inteligência artificial"
        aria-hidden={!aiTeamOpen}
      >
        <div className="sidebar-ai-team-inner">
          <span className="sidebar-ai-title">Suas IAs</span>
          <div>
            {access.agents
              .filter((agent) => agent.id !== 'delivery_diagnostic')
              .map((agent) => {
                const [name, role = 'Assistente'] = agent.name.split(/\s+—\s+/);
                return (
                  <button
                    type="button"
                    tabIndex={aiTeamOpen ? 0 : -1}
                    className={`${agent.available ? '' : 'is-locked'}${selectedAgentId === agent.id ? ' is-selected' : ''}`}
                    key={agent.id}
                    onClick={() => openAgent(agent.id)}
                    title={agent.description}
                  >
                    <AgentAvatar id={agent.id} />
                    <span>
                      <strong>{name}</strong>
                      <small>{role}</small>
                    </span>
                    <i
                      className={agent.available ? 'is-online' : ''}
                      aria-label={agent.available ? 'Disponível' : 'Indisponível'}
                    />
                  </button>
                );
              })}
          </div>
        </div>
      </section>
    ) : null;

  const item = (entry: ModuleEntry, keyPrefix = '') => {
    const active = activeId === entry.id;
    const locked = entry.requires && !access.features.includes(entry.requires);
    const count = entry.counter ? counters[entry.counter] : undefined;
    // A equipe de IA abre a lista dos agentes no próprio menu, em vez de ir direto para um deles.
    if (entry.id === 'ai-team')
      return (
        <div key={keyPrefix + entry.id} className="sidebar-ai-group">
          <button
            type="button"
            className={`sidebar-operation-item ai-team-toggle${aiTeamOpen || active ? ' active' : ''}`}
            aria-expanded={aiTeamOpen}
            aria-controls="sidebar-ai-agents"
            title={compact ? entry.label : undefined}
            onClick={onToggleAiTeam}
          >
            <span className="operation-icon" aria-hidden="true">
              <Icon name={entry.icon} />
            </span>
            <span className="operation-label">{entry.label}</span>
            <i aria-hidden="true" />
          </button>
          {/* Se a equipe estiver nos fixados, a lista abre ali, e não duas vezes. */}
          {(keyPrefix ? true : !pinned.some((pin) => pin.id === 'ai-team')) && agentsList()}
        </div>
      );
    return (
      <button
        type="button"
        key={keyPrefix + entry.id}
        className={`sidebar-operation-item ${entry.id}-nav${active ? ' active' : ''}`}
        aria-current={active ? 'page' : undefined}
        title={compact ? entry.label : undefined}
        onClick={() => onOpenModuleEntry(entry)}
      >
        <span className="operation-icon" aria-hidden="true">
          <Icon name={entry.icon} />
        </span>
        <span className="operation-label">{entry.label}</span>
        {count ? <span className="operation-count">{count > 99 ? '99+' : count}</span> : null}
        {locked && <span className="operation-tag is-plan">{entry.requires === 'ai' ? 'CRM AI' : 'CRM'}</span>}
      </button>
    );
  };

  /** Módulos do grupo que entram no menu, com o atalho "Seus pedidos" logo depois da Visão geral. */
  const groupEntries = (groupId: string) => {
    const entries = LISTED_MODULES.filter((entry) => entry.group === groupId && entry.sidebar !== false);
    if (groupId === ORDERS_INSIGHTS_ENTRY.group && hasOrders) {
      const after = entries.findIndex((entry) => entry.id === 'overview');
      entries.splice(after + 1, 0, ORDERS_INSIGHTS_ENTRY);
    }
    return entries.filter(visibleEntry);
  };

  return (
    <aside id="dashboard-nav" className={compact ? 'is-compact' : undefined}>
      <div className="sidebar-top">
        <Logo />
        <button
          type="button"
          className="sidebar-compact-toggle"
          onClick={onToggleCompact}
          aria-pressed={compact}
          aria-label={compact ? 'Expandir menu' : 'Recolher menu'}
          title={compact ? 'Expandir menu' : 'Recolher menu'}
        >
          <Icon name="panel" />
        </button>
      </div>
      {!compact && <StatusDaLoja podeMudar={allowed('pdv')} />}
      <button
        type="button"
        className="sidebar-search"
        onClick={onOpenSearch}
        title={compact ? 'Procurar módulo' : undefined}
      >
        <span aria-hidden="true">
          <Icon name="search" />
        </span>
        <span className="sidebar-search-label">Procurar módulo</span>
        <kbd>{isMac ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <nav aria-label="Módulos">
        <a
          href="/dashboard"
          className={`sidebar-home ${homeActive ? 'active' : ''}`}
          aria-current={homeActive ? 'page' : undefined}
          title={compact ? 'Início' : undefined}
          onClick={(event) => {
            event.preventDefault();
            onGoHome();
          }}
        >
          <span className="sidebar-link-icon" aria-hidden="true">
            <Icon name="home" />
          </span>
          <span className="sidebar-link-label">Início</span>
        </a>
        <div className="sidebar-operations">
          {pinned.length > 0 && (
            <>
              <span className="operation-group-title">Fixados</span>
              {pinned.map((entry) => item(entry, 'fixado-'))}
            </>
          )}
          {MODULE_GROUPS.map((group, index) => {
            const entries = groupEntries(group.id);
            if (!entries.length) return null;
            // O grupo do módulo aberto fica sempre visível; no menu recolhido não há grupos fechados.
            const open = compact || !collapsed.includes(group.id) || entries.some((entry) => entry.id === activeId);
            const divider = index > 0 || pinned.length > 0;
            return (
              <div key={group.id} className={`operation-group${divider ? ' operation-group-divider' : ''}`}>
                <button
                  type="button"
                  className="operation-group-title operation-group-toggle"
                  aria-expanded={open}
                  aria-controls={`menu-grupo-${group.id}`}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span>{group.title}</span>
                  <Icon name="chevronDown" />
                </button>
                {/* Sanfona animada: a altura e os itens entram suaves; fechada, nada nela recebe o foco (inert). */}
                <div
                  id={`menu-grupo-${group.id}`}
                  className={`operation-group-items${open ? ' is-open' : ''}`}
                  aria-hidden={!open}
                  {...(open ? {} : { inert: '' })}
                >
                  <div className="operation-group-inner">
                    {entries.map((entry, position) => (
                      <div
                        key={entry.id}
                        className="operation-group-entry"
                        style={{ '--i': position } as CSSProperties}
                      >
                        {item(entry)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </nav>
      {/* Várias lojas na mesma conta: só aparece quando o administrador liberou mais de uma. */}
      {!compact && <StoreSwitcher />}
      {/* Só o administrador do sistema: atalho para a área de clientes, planos e equipe interna. */}
      {access.isAdmin && (
        <button
          type="button"
          className="operation-credit is-admin"
          onClick={() => navigate('/admin')}
          title={compact ? 'Clientes e planos' : undefined}
        >
          <span aria-hidden="true">
            <Icon name="shield" />
          </span>
          <span>
            <strong>Clientes e planos</strong>
            <small>Administração</small>
          </span>
        </button>
      )}
      {allowed('plans') && (
        <button
          type="button"
          className={`operation-credit is-${planChip.tone}`}
          onClick={onOpenPlans}
          title={compact ? planChip.label : undefined}
        >
          <span aria-hidden="true">
            <Icon name="sparkles" />
          </span>
          <span>
            <strong>{planChip.label}</strong>
            <small>Ver planos</small>
          </span>
        </button>
      )}
      <div className={`account-menu ${accountOpen ? 'is-open' : ''}`}>
        {accountOpen && (
          <div className="account-popover" role="dialog" aria-label="Opções da conta">
            <header>
              <ProfileAvatar src={data.user.avatarUrl} initials={initials} large />
              <div>
                <strong>{data.user.name}</strong>
                <small>{data.user.email}</small>
              </div>
            </header>
            <div className="account-actions">
              <button type="button" onClick={editFromAccount}>
                <span aria-hidden="true">
                  <Icon name="gear" />
                </span>{' '}
                {access.permissions.includes('settings') ? 'Editar delivery' : 'Minha conta'}
              </button>
              {desktopUpdates && (
                <button type="button" onClick={() => void checkUpdates()} disabled={checkingUpdates}>
                  <span aria-hidden="true">
                    <Icon name="download" />
                  </span>{' '}
                  {checkingUpdates ? 'Verificando…' : 'Verificar atualizações'}
                </button>
              )}
              <button type="button" onClick={leaveAccount}>
                <span aria-hidden="true">
                  <Icon name="logout" />
                </span>{' '}
                Sair
              </button>
            </div>
            {appVersion && <small className="account-version">Delivery das Quebradas para Windows · versão {appVersion}</small>}
            <button type="button" className="account-switch" onClick={leaveAccount}>
              <span aria-hidden="true">
                <Icon name="plus" />
              </span>{' '}
              Entrar com outra conta
            </button>
          </div>
        )}
        <button
          type="button"
          className="account-trigger"
          aria-expanded={accountOpen}
          aria-haspopup="dialog"
          title={compact ? data.user.name : undefined}
          onClick={onToggleAccount}
        >
          <ProfileAvatar src={data.user.avatarUrl} initials={initials} />
          <span className="account-identity">
            <strong>{data.user.name}</strong>
            <small>{data.user.email}</small>
          </span>
          <span className="account-chevron" aria-hidden="true">
            <Icon name="chevronUp" />
          </span>
        </button>
      </div>
    </aside>
  );
}
