import { Logo } from '../../components/ui';
import { Icon } from '../../components/Icon';
import type { OperationsModule } from '../../components/OperationsModulePanel';
import type { AgentId, DashboardData } from '../../types';
import { SECTIONS } from './agents';
import { daysLeft, PLAN_NAMES } from '../../config/planos';
import { allowedArea, entryArea, MODULES, usePinnedModules, type ModuleEntry } from './moduleCatalog';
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
  onToggleAiTeam: () => void;
  onToggleAccount: () => void;
  onGoToSection: (id: string) => void;
  onOpenOperationalView: (view: 'whatsapp' | 'pdv' | 'delivery' | 'printer') => void;
  onOpenOperationsModule: (module: OperationsModule) => void;
  onOpenAgent: (agentId: AgentId) => void;
  homeView: boolean;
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

/** Menu lateral: seções do painel, central de operações, equipe de IA e conta. */
export function DashboardSidebar({
  data, initials, hasOrders, activeSection, accountView, whatsappView, pdvView, deliveryAreasView, printerView, operationsModule, selectedAgentId,
  aiTeamOpen, accountOpen, onToggleAiTeam, onToggleAccount, onGoToSection: goToSection, onOpenOperationalView: openOperationalView,
  onOpenOperationsModule: openOperationsModule, onOpenAgent: openAgent, homeView, onGoHome, onOpenModuleEntry, onOpenPlans, onEditFromAccount: editFromAccount, onLeave: leaveAccount
}: Props) {
  const { access } = data;
  const crmLocked = !access.features.includes('crm');
  const aiLocked = !access.features.includes('ai');
  const allowed = (area: string) => allowedArea(access.permissions, area);
  const planChip = sidebarPlan(access);
  const { pins } = usePinnedModules(data.user.id);
  const pinned = pins.map((id) => MODULES.find((entry) => entry.id === id)).filter((entry): entry is ModuleEntry => Boolean(entry) && allowed(entryArea(entry!)));
  const onHome = homeView && !accountView && !whatsappView && !pdvView && !deliveryAreasView && !printerView && !operationsModule && !selectedAgentId;
  return (
      <aside id="dashboard-nav">
        <Logo />
        <nav>
          <a href="#inicio" className={`sidebar-home ${onHome ? 'active' : ''}`} onClick={(event) => { event.preventDefault(); onGoHome(); }}>Início</a>
          {SECTIONS.filter((section) => (section.id !== 'pedidos' || hasOrders) && allowed(section.id)).map((section) => section.id === 'equipe' ? (
            <button
              type="button"
              key={section.id}
              className={`ai-team-toggle ${aiTeamOpen ? 'active' : ''}`}
              aria-expanded={aiTeamOpen}
              aria-controls="sidebar-ai-agents"
              onClick={onToggleAiTeam}
            >
              <span>{section.label}</span><i aria-hidden="true" />
            </button>
          ) : (
            <a
              key={section.id}
            className={!onHome && !accountView && !whatsappView && !pdvView && !deliveryAreasView && !printerView && !operationsModule && activeSection === section.id ? 'active' : ''}
              href={`#${section.id}`}
              onClick={(event) => {
                event.preventDefault();
                goToSection(section.id);
              }}
            >
              {section.label}
            </a>
          ))}
          <div className="sidebar-operations" aria-label="Central de operações">
            {pinned.length > 0 && <>
              <span className="operation-group-title">Fixados</span>
              {pinned.map((entry) => <button type="button" key={entry.id} className="sidebar-operation-item sidebar-pinned-item" onClick={() => onOpenModuleEntry(entry)}><span className="operation-icon" aria-hidden="true"><Icon name={entry.icon} /></span><span className="operation-label">{entry.label}</span></button>)}
            </>}
            {["whatsapp","pdv","plans","scheduled","cash","menu","delivery","couriers","diagnostico","kds","invoices","advanced","payment","robot"].some(allowed) && <span className={`operation-group-title${pinned.length ? ' operation-group-divider' : ''}`}>Seu dia a dia</span>}
            {allowed('whatsapp') && <button type="button" className={`sidebar-operation-item whatsapp-nav ${whatsappView ? 'active' : ''}`} onClick={() => openOperationalView('whatsapp')}><span className="operation-icon" aria-hidden="true"><Icon name="chat" /></span><span className="operation-label">WhatsApp</span></button>}
            {allowed('pdv') && <button type="button" className={`sidebar-operation-item pdv-nav ${pdvView ? 'active' : ''}`} onClick={() => openOperationalView('pdv')}><span className="operation-icon" aria-hidden="true"><Icon name="receipt" /></span><span className="operation-label">Pedidos balcão (PDV)</span></button>}
            {allowed('plans') && <button type="button" className={`operation-credit is-${planChip.tone}`} onClick={onOpenPlans}><span aria-hidden="true"><Icon name="sparkles" /></span><span><strong>{planChip.label}</strong><small>Ver planos</small></span></button>}
            {allowed('pdv') && <button type="button" className="sidebar-operation-item salon-orders-nav" onClick={() => openOperationalView('pdv')}><span className="operation-icon" aria-hidden="true"><Icon name="table" /></span><span className="operation-label">Pedidos salão</span></button>}
            {allowed('scheduled') && <button type="button" className={`sidebar-operation-item scheduled-nav ${operationsModule === 'scheduled' ? 'active' : ''}`} onClick={() => openOperationsModule('scheduled')}><span className="operation-icon" aria-hidden="true"><Icon name="calendar" /></span><span className="operation-label">Pedidos agendados</span></button>}
            {allowed('cash') && <button type="button" className={`sidebar-operation-item cash-nav ${operationsModule === 'cash' ? 'active' : ''}`} onClick={() => openOperationsModule('cash')}><span className="operation-icon" aria-hidden="true"><Icon name="coins" /></span><span className="operation-label">Caixa</span></button>}
            {allowed('menu') && <button type="button" className={`sidebar-operation-item menu-manager-nav ${operationsModule === 'menu' ? 'active' : ''}`} onClick={() => openOperationsModule('menu')}><span className="operation-icon" aria-hidden="true"><Icon name="list" /></span><span className="operation-label">Gestor de cardápio</span><span className="operation-chevron" aria-hidden="true">›</span></button>}
            {allowed('delivery') && <button type="button" className={`sidebar-operation-item delivery-areas-nav ${deliveryAreasView ? 'active' : ''}`} onClick={() => openOperationalView('delivery')}><span className="operation-icon" aria-hidden="true"><Icon name="pin" /></span><span className="operation-label">Entregas</span><span className="operation-chevron" aria-hidden="true">›</span></button>}
            {allowed('couriers') && <button type="button" className={`sidebar-operation-item couriers-nav ${operationsModule === 'couriers' ? 'active' : ''}`} onClick={() => openOperationsModule('couriers')}><span className="operation-icon" aria-hidden="true"><Icon name="scooter" /></span><span className="operation-label">Entregadores</span></button>}
            {allowed('diagnostico') && <button type="button" className="sidebar-operation-item performance-nav" onClick={() => goToSection('diagnostico')}><span className="operation-icon" aria-hidden="true"><Icon name="trend" /></span><span className="operation-label">Meu desempenho</span></button>}
            {allowed('kds') && <button type="button" className={`sidebar-operation-item kitchen-nav ${operationsModule === 'kds' ? 'active' : ''}`} onClick={() => openOperationsModule('kds')}><span className="operation-icon" aria-hidden="true"><Icon name="flame" /></span><span className="operation-label">Cozinha · KDS</span></button>}
            {allowed('invoices') && <button type="button" className={`sidebar-operation-item invoice-nav ${operationsModule === 'invoices' ? 'active' : ''}`} onClick={() => openOperationsModule('invoices')}><span className="operation-icon" aria-hidden="true"><Icon name="doc" /></span><span className="operation-label">Notas fiscais</span><span className="operation-tag is-soon">Em breve</span></button>}
            {allowed('advanced') && <button type="button" className={`sidebar-operation-item management-nav ${operationsModule === 'advanced' ? 'active' : ''}`} onClick={() => openOperationsModule('advanced')}><span className="operation-icon" aria-hidden="true"><Icon name="gauge" /></span><span className="operation-label">Gestão avançada</span><span className="operation-tag is-soon">Em breve</span><span className="operation-chevron" aria-hidden="true">›</span></button>}
            {allowed('stock') && <button type="button" className={`sidebar-operation-item stock-nav ${operationsModule === 'stock' ? 'active' : ''}`} onClick={() => openOperationsModule('stock')}><span className="operation-icon" aria-hidden="true"><Icon name="inbox" /></span><span className="operation-label">Ficha técnica e estoque</span></button>}
            {allowed('payment') && <button type="button" className={`sidebar-operation-item payment-nav ${operationsModule === 'payment' ? 'active' : ''}`} onClick={() => openOperationsModule('payment')}><span className="operation-icon" aria-hidden="true"><Icon name="card" /></span><span className="operation-label">Pagamento online (Pix)</span></button>}
            {allowed('robot') && <button type="button" className={`sidebar-operation-item robot-nav ${operationsModule === 'robot' ? 'active' : ''}`} onClick={() => openOperationsModule('robot')}><span className="operation-icon" aria-hidden="true"><Icon name="bot" /></span><span className="operation-label">Atendente de IA</span>{aiLocked && <span className="operation-tag is-plan">CRM AI</span>}<span className="operation-chevron" aria-hidden="true">›</span></button>}

            {["pdv","salon-settings"].some(allowed) && <span className="operation-group-title operation-group-divider">Meu salão</span>}
            {allowed('pdv') && <button type="button" className="sidebar-operation-item salon-nav" onClick={() => openOperationalView('pdv')}><span className="operation-icon" aria-hidden="true"><Icon name="store" /></span><span className="operation-label">Gestão de salão</span></button>}
            {allowed('salon-settings') && <button type="button" className={`sidebar-operation-item salon-settings-nav ${operationsModule === 'salon-settings' ? 'active' : ''}`} onClick={() => openOperationsModule('salon-settings')}><span className="operation-icon" aria-hidden="true"><Icon name="gear" /></span><span className="operation-label">Mesas e QR Code</span><span className="operation-chevron" aria-hidden="true">›</span></button>}

            {["crm-customers","crm-relationship","crm-funnel","crm-campaigns"].some(allowed) && <span className="operation-group-title operation-group-divider">CRM</span>}
            {allowed('crm-customers') && <button type="button" className={`sidebar-operation-item crm-customers-nav ${operationsModule === 'crm-customers' ? 'active' : ''}`} onClick={() => openOperationsModule('crm-customers')}><span className="operation-icon" aria-hidden="true"><Icon name="users" /></span><span className="operation-label">Clientes</span>{crmLocked && <span className="operation-tag is-plan">CRM</span>}</button>}
            {allowed('crm-relationship') && <button type="button" className={`sidebar-operation-item crm-relationship-nav ${operationsModule === 'crm-relationship' ? 'active' : ''}`} onClick={() => openOperationsModule('crm-relationship')}><span className="operation-icon" aria-hidden="true"><Icon name="repeat" /></span><span className="operation-label">Relacionamento</span>{crmLocked && <span className="operation-tag is-plan">CRM</span>}</button>}
            {allowed('crm-funnel') && <button type="button" className={`sidebar-operation-item crm-funnel-nav ${operationsModule === 'crm-funnel' ? 'active' : ''}`} onClick={() => openOperationsModule('crm-funnel')}><span className="operation-icon" aria-hidden="true"><Icon name="funnel" /></span><span className="operation-label">Funil de vendas</span>{crmLocked && <span className="operation-tag is-plan">CRM</span>}</button>}
            {allowed('crm-campaigns') && <button type="button" className={`sidebar-operation-item crm-campaigns-nav ${operationsModule === 'crm-campaigns' ? 'active' : ''}`} onClick={() => openOperationsModule('crm-campaigns')}><span className="operation-icon" aria-hidden="true"><Icon name="chat" /></span><span className="operation-label">Campanhas</span>{crmLocked && <span className="operation-tag is-plan">CRM</span>}</button>}

            {["coupons","promotions","recovery","cashback"].some(allowed) && <span className="operation-group-title operation-group-divider">Venda mais</span>}
            {allowed('coupons') && <button type="button" className={`sidebar-operation-item coupons-nav ${operationsModule === 'coupons' ? 'active' : ''}`} onClick={() => openOperationsModule('coupons')}><span className="operation-icon" aria-hidden="true"><Icon name="tag" /></span><span className="operation-label">Cupons</span></button>}
            {allowed('promotions') && <button type="button" className={`sidebar-operation-item promotions-nav ${operationsModule === 'promotions' ? 'active' : ''}`} onClick={() => openOperationsModule('promotions')}><span className="operation-icon" aria-hidden="true"><Icon name="calendar" /></span><span className="operation-label">Promoções</span></button>}
            {allowed('recovery') && <button type="button" className={`sidebar-operation-item recovery-nav ${operationsModule === 'recovery' ? 'active' : ''}`} onClick={() => openOperationsModule('recovery')}><span className="operation-icon" aria-hidden="true"><Icon name="cart" /></span><span className="operation-label">Recuperador de vendas</span>{crmLocked && <span className="operation-tag is-plan">CRM</span>}</button>}
            {allowed('cashback') && <button type="button" className={`sidebar-operation-item cashback-nav ${operationsModule === 'cashback' ? 'active' : ''}`} onClick={() => openOperationsModule('cashback')}><span className="operation-icon" aria-hidden="true"><Icon name="coins" /></span><span className="operation-label">Cashback</span>{crmLocked && <span className="operation-tag is-plan">CRM</span>}</button>}

            {["satisfaction"].some(allowed) && <span className="operation-group-title operation-group-divider">Análises</span>}
            {allowed('satisfaction') && <button type="button" className={`sidebar-operation-item satisfaction-nav ${operationsModule === 'satisfaction' ? 'active' : ''}`} onClick={() => openOperationsModule('satisfaction')}><span className="operation-icon" aria-hidden="true"><Icon name="star" /></span><span className="operation-label">Satisfação</span></button>}

            {["delivery","hours","team","printer"].some(allowed) && <span className="operation-group-title operation-group-divider">Configurações</span>}
            {allowed('delivery') && <button type="button" className={`sidebar-operation-item delivery-areas-nav ${deliveryAreasView ? 'active' : ''}`} onClick={() => openOperationalView('delivery')}><span className="operation-icon" aria-hidden="true"><Icon name="pin" /></span><span className="operation-label">Áreas de entrega</span></button>}
            {allowed('hours') && <button type="button" className={`sidebar-operation-item hours-nav ${operationsModule === 'hours' ? 'active' : ''}`} onClick={() => openOperationsModule('hours')}><span className="operation-icon" aria-hidden="true"><Icon name="calendar" /></span><span className="operation-label">Horário de funcionamento</span></button>}
            {allowed('team') && <button type="button" className={`sidebar-operation-item team-nav ${operationsModule === 'team' ? 'active' : ''}`} onClick={() => openOperationsModule('team')}><span className="operation-icon" aria-hidden="true"><Icon name="users" /></span><span className="operation-label">Equipe</span></button>}
            {allowed('status-notices') && <button type="button" className={`sidebar-operation-item notices-nav ${operationsModule === 'status-notices' ? 'active' : ''}`} onClick={() => openOperationsModule('status-notices')}><span className="operation-icon" aria-hidden="true"><Icon name="chat" /></span><span className="operation-label">Avisos no WhatsApp</span></button>}
            {allowed('activity') && <button type="button" className={`sidebar-operation-item activity-nav ${operationsModule === 'activity' ? 'active' : ''}`} onClick={() => openOperationsModule('activity')}><span className="operation-icon" aria-hidden="true"><Icon name="shield" /></span><span className="operation-label">Registro de atividades</span></button>}
            {allowed('printer') && <button type="button" className={`sidebar-operation-item printer-nav ${printerView ? 'active' : ''}`} onClick={() => openOperationalView('printer')}><span className="operation-icon" aria-hidden="true"><Icon name="printer" /></span><span className="operation-label">Impressora</span></button>}
          </div>
        </nav>
        {allowed('equipe') && <section id="sidebar-ai-agents" className={`sidebar-ai-team ${aiTeamOpen ? 'is-open' : ''}`} aria-label="Equipe de inteligência artificial" aria-hidden={!aiTeamOpen}>
          <div className="sidebar-ai-team-inner">
            <span className="sidebar-ai-title">Suas IAs</span>
            <div>
            {access.agents.filter((agent) => agent.id !== 'delivery_diagnostic').map((agent) => {
              const [name, role = 'Assistente'] = agent.name.split(/\s+—\s+/);
              return (
                <button type="button" tabIndex={aiTeamOpen ? 0 : -1} className={`${agent.available ? '' : 'is-locked'}${selectedAgentId === agent.id ? ' is-selected' : ''}`} key={agent.id} onClick={() => openAgent(agent.id)} title={agent.description}>
                  <AgentAvatar id={agent.id} />
                  <span><strong>{name}</strong><small>{role}</small></span>
                  <i className={agent.available ? 'is-online' : ''} aria-label={agent.available ? 'Disponível' : 'Indisponível'} />
                </button>
              );
            })}
            </div>
          </div>
        </section>}
        <div className={`account-menu ${accountOpen ? 'is-open' : ''}`}>
          {accountOpen && (
            <div className="account-popover" role="dialog" aria-label="Opções da conta">
              <header>
                <ProfileAvatar src={data.user.avatarUrl} initials={initials} large />
                <div><strong>{data.user.name}</strong><small>{data.user.email}</small></div>
              </header>
              <div className="account-actions">
                <button type="button" onClick={editFromAccount}><span aria-hidden="true"><Icon name="gear" /></span> {access.permissions.includes('settings') ? 'Editar delivery' : 'Minha conta'}</button>
                <button type="button" onClick={leaveAccount}><span aria-hidden="true"><Icon name="logout" /></span> Sair</button>
              </div>
              <button type="button" className="account-switch" onClick={leaveAccount}><span aria-hidden="true"><Icon name="plus" /></span> Entrar com outra conta</button>
            </div>
          )}
          <button
            type="button"
            className="account-trigger"
            aria-expanded={accountOpen}
            aria-haspopup="dialog"
            onClick={onToggleAccount}
          >
            <ProfileAvatar src={data.user.avatarUrl} initials={initials} />
            <span className="account-identity"><strong>{data.user.name}</strong><small>{data.user.email}</small></span>
            <span className="account-chevron" aria-hidden="true"><Icon name="chevronUp" /></span>
          </button>
        </div>
      </aside>
  );
}
