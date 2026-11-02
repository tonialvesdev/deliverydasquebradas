import { useCallback, useEffect, useState } from 'react';
import { Logo } from '../../components/ui';
import { Icon, type IconName } from '../../components/Icon';
import type { OperationsModule } from '../../components/OperationsModulePanel';
import type { AgentId, DashboardData } from '../../types';
import { SECTIONS } from './agents';
import { daysLeft, PLAN_NAMES } from '../../config/planos';
import { allowedArea, entryArea, MODULES, SIDEBAR_GROUPS, usePinnedModules, type ModuleEntry } from './moduleCatalog';
import type { ModuleCounters } from './moduleCounters';
import { AgentAvatar, ProfileAvatar } from './Avatars';

type Props = {
  data: DashboardData;
  initials: string;
  /** Há pedidos importados: libera o atalho "Seus pedidos". */
  hasOrders: boolean;
  activeSection: string;
  accountView: boolean;
  whatsappView: boolean;
  pdvView: boolean;
  deliveryAreasView: boolean;
  printerView: boolean;
  operationsModule: OperationsModule | null;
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
  onGoToSection: (id: string) => void;
  onOpenAgent: (agentId: AgentId) => void;
  homeView: boolean;
  onGoHome: () => void;
  onOpenModuleEntry: (entry: ModuleEntry) => void;
  onOpenPlans: () => void;
  onEditFromAccount: () => void;
  onLeave: () => void;
};

const SECTION_ICONS: Record<string, IconName> = {
  'visao-geral': 'gauge',
  diagnostico: 'trend',
  pedidos: 'bag',
  equipe: 'sparkles'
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

const collapsedKey = (userId: string) => `maispedido:menu-recolhido:${userId}`;

/** Grupos do menu que a pessoa fechou (neste navegador). */
function useCollapsedGroups(userId: string) {
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      const value = JSON.parse(window.localStorage.getItem(collapsedKey(userId)) || '[]');
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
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

/** Qual módulo do catálogo está aberto agora (para marcar no menu). */
function activeEntryId(
  props: Pick<Props, 'whatsappView' | 'pdvView' | 'deliveryAreasView' | 'printerView' | 'operationsModule'>
) {
  if (props.whatsappView) return 'whatsapp';
  if (props.pdvView) return 'pdv';
  if (props.deliveryAreasView) return 'delivery';
  if (props.printerView) return 'printer';
  return props.operationsModule ?? null;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Menu lateral: seções do painel, módulos agrupados (do catálogo), equipe de IA e conta. */
export function DashboardSidebar(props: Props) {
  const {
    data,
    initials,
    hasOrders,
    activeSection,
    accountView,
    selectedAgentId,
    aiTeamOpen,
    accountOpen,
    counters,
    compact,
    onToggleCompact,
    onOpenSearch,
    onToggleAiTeam,
    onToggleAccount,
    onGoToSection: goToSection,
    onOpenAgent: openAgent,
    homeView,
    onGoHome,
    onOpenModuleEntry,
    onOpenPlans,
    onEditFromAccount: editFromAccount,
    onLeave: leaveAccount
  } = props;
  const { access } = data;
  const allowed = (area: string) => allowedArea(access.permissions, area);
  const planChip = sidebarPlan(access);
  const { pins } = usePinnedModules(data.user.id);
  const { collapsed, toggle: toggleGroup } = useCollapsedGroups(data.user.id);
  const activeId = activeEntryId(props);
  const inModule = Boolean(activeId) || accountView || Boolean(selectedAgentId);
  const onHome = homeView && !inModule;
  const visibleEntry = (entry: ModuleEntry | undefined): entry is ModuleEntry =>
    Boolean(entry) && !entry!.soon && allowed(entryArea(entry!));
  const pinned = pins.map((id) => MODULES.find((entry) => entry.id === id)).filter(visibleEntry);

  const item = (entry: ModuleEntry, keyPrefix = '') => {
    const label = entry.navLabel ?? entry.label;
    const locked = entry.requires && !access.features.includes(entry.requires);
    const count = entry.counter ? counters[entry.counter] : undefined;
    return (
      <button
        type="button"
        key={keyPrefix + entry.id}
        className={`sidebar-operation-item ${entry.id}-nav${activeId === entry.id ? ' active' : ''}`}
        aria-current={activeId === entry.id ? 'page' : undefined}
        title={compact ? label : undefined}
        onClick={() => onOpenModuleEntry(entry)}
      >
        <span className="operation-icon" aria-hidden="true">
          <Icon name={entry.icon} />
        </span>
        <span className="operation-label">{label}</span>
        {count ? <span className="operation-count">{count > 99 ? '99+' : count}</span> : null}
        {locked && <span className="operation-tag is-plan">{entry.requires === 'ai' ? 'CRM AI' : 'CRM'}</span>}
      </button>
    );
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
      <nav>
        <a
          href="#inicio"
          className={`sidebar-home ${onHome ? 'active' : ''}`}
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
        {SECTIONS.filter((section) => (section.id !== 'pedidos' || hasOrders) && allowed(section.id)).map((section) =>
          section.id === 'equipe' ? (
            <button
              type="button"
              key={section.id}
              className={`ai-team-toggle ${aiTeamOpen ? 'active' : ''}`}
              aria-expanded={aiTeamOpen}
              aria-controls="sidebar-ai-agents"
              title={compact ? section.label : undefined}
              onClick={onToggleAiTeam}
            >
              <span className="sidebar-link-icon" aria-hidden="true">
                <Icon name={SECTION_ICONS[section.id]} />
              </span>
              <span className="sidebar-link-label">{section.label}</span>
              <i aria-hidden="true" />
            </button>
          ) : (
            <a
              key={section.id}
              className={!onHome && !inModule && activeSection === section.id ? 'active' : ''}
              href={`#${section.id}`}
              title={compact ? section.label : undefined}
              onClick={(event) => {
                event.preventDefault();
                goToSection(section.id);
              }}
            >
              <span className="sidebar-link-icon" aria-hidden="true">
                <Icon name={SECTION_ICONS[section.id]} />
              </span>
              <span className="sidebar-link-label">{section.label}</span>
            </a>
          )
        )}
        <div className="sidebar-operations" aria-label="Módulos">
          {pinned.length > 0 && (
            <>
              <span className="operation-group-title">Fixados</span>
              {pinned.map((entry) => item(entry, 'fixado-'))}
            </>
          )}
          {SIDEBAR_GROUPS.map((group, index) => {
            const entries = group.modules.map((id) => MODULES.find((entry) => entry.id === id)).filter(visibleEntry);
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
                <div id={`menu-grupo-${group.id}`} className="operation-group-items" hidden={!open}>
                  {entries.map((entry) => item(entry))}
                </div>
              </div>
            );
          })}
        </div>
      </nav>
      {allowed('equipe') && (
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
              <button type="button" onClick={leaveAccount}>
                <span aria-hidden="true">
                  <Icon name="logout" />
                </span>{' '}
                Sair
              </button>
            </div>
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
