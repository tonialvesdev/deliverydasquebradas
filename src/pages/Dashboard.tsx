import { Suspense, useEffect, useLayoutEffect, useState, useRef } from 'react';
import { saoPauloDay } from '../utils/orderStatus';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Card, Button, WindowChrome } from '../components/ui';
import { CoherenceWarnings, OrdersInsightsPanel } from '../components/pedidos/OrdersInsights';
import { OrdersImport } from '../components/pedidos/OrdersImport';
import { AutoPrintStation } from '../components/pedidos/AutoPrintStation';
import { OrderNotificationMonitor } from '../components/pedidos/OrderNotificationMonitor';
import type { OperationsModule } from '../components/OperationsModulePanel';
import { PanelFallback } from '../components/PanelFallback';
import { lazyNamed } from '../utils/lazyNamed';
import { AnimatedNumber } from '../components/motion';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
import { useAppSession } from '../context/session';
import { api, ApiError } from '../services/api/client';
import type { AgentId, Business, DashboardData, SalesPeriodSummary, StorefrontSettings } from '../types';
import { CATEGORY_LABELS } from '../agents/diagnostic/config';
import { getScoreClassification } from '../agents/diagnostic/scoring';
import { MilestoneCard } from './dashboard/MilestoneCard';
import { smoothScrollTo } from '../utils/scroll';
import { loadMenuCatalog, saveMenuCatalog } from '../services/menuCatalog';
import { SECTIONS } from './dashboard/agents';
import { DashboardSidebar } from './dashboard/DashboardSidebar';
import { EmailConfirmBanner } from './dashboard/EmailConfirmBanner';
import { PlanBanner } from './dashboard/PlanBanner';
import { HomeLauncher } from './dashboard/HomeLauncher';
import { allowedArea, entryArea, type ModuleEntry } from './dashboard/moduleCatalog';
import { useModuleCounters } from './dashboard/moduleCounters';
import { CommandPalette } from './dashboard/CommandPalette';
import { describePlan } from '../config/planos';
import { EditForm } from './dashboard/EditForm';
import { animateViewEntrance } from '../utils/transicoes';
import { money, percentChange } from './dashboard/format';
import { StorefrontPreviewDialog } from './dashboard/StorefrontPreviewDialog';
import { useStorefrontPreview } from './dashboard/useStorefrontPreview';
import { Icon } from '../components/Icon';

// Cada módulo é baixado só quando aberto (PDV, mapa de entregas, CRM…): o painel abre bem mais leve.
const WhatsAppPanel = lazyNamed(() => import('../components/integracoes/WhatsAppPanel'), 'WhatsAppPanel');
const PdvPanel = lazyNamed(() => import('../components/pdv/PdvPanel'), 'PdvPanel');
const DeliveryAreasPanel = lazyNamed(
  () => import('../components/configuracoes/DeliveryAreasPanel'),
  'DeliveryAreasPanel'
);
const PrinterPanel = lazyNamed(() => import('../components/configuracoes/PrinterPanel'), 'PrinterPanel');
const OperationsModulePanel = lazyNamed(() => import('../components/OperationsModulePanel'), 'OperationsModulePanel');
const AccountSettings = lazyNamed(() => import('./dashboard/AccountSettings'), 'AccountSettings');
const AgentChat = lazyNamed(() => import('./dashboard/AgentChat'), 'AgentChat');

export function Dashboard() {
  const { user, signOut } = useAppSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeSection, setActiveSection] = useState(SECTIONS[0].id);
  const [navOpen, setNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountView, setAccountView] = useState(false);
  const [whatsappView, setWhatsAppView] = useState(false);
  const [pdvView, setPdvView] = useState(false);
  const [deliveryAreasView, setDeliveryAreasView] = useState(false);
  const [printerView, setPrinterView] = useState(false);
  const [operationsModule, setOperationsModule] = useState<OperationsModule | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId | null>(null);
  const [aiTeamOpen, setAiTeamOpen] = useState(false);
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [salesPeriod, setSalesPeriod] = useState<SalesPeriodSummary | null>(null);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [periodError, setPeriodError] = useState('');
  // Tela Início (cartões com todos os módulos): a primeira depois do login.
  const [homeView, setHomeView] = useState(true);
  const [storefront, setStorefront] = useState<StorefrontSettings | null>(null);
  const preview = useStorefrontPreview(storefront);
  // Só anima as barras depois que o negócio apareceu: a largura sai de 0 para o valor real.
  const [barsReady, setBarsReady] = useState(false);
  const { counters: moduleCounters, lowStock } = useModuleCounters(data?.access);
  const [searchOpen, setSearchOpen] = useState(false);
  // Menu recolhido (só ícones), lembrado neste navegador.
  const [navCompact, setNavCompact] = useState(() => {
    try {
      return window.localStorage.getItem('maispedido:menu-compacto') === '1';
    } catch {
      return false;
    }
  });
  const toggleNavCompact = (value = !navCompact) => {
    setNavCompact(value);
    try {
      window.localStorage.setItem('maispedido:menu-compacto', value ? '1' : '0');
    } catch {
      /* sem armazenamento: só nesta tela */
    }
  };

  const emailPending = Boolean(data?.user.emailPending);
  useEffect(() => {
    if (!emailPending) return;
    const check = () => {
      void api
        .dashboard()
        .then((result) => {
          if (!result.user.emailPending) setData(result);
        })
        .catch(() => undefined);
    };
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [emailPending]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    api
      .dashboard()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) return; // o guard redireciona
        setError(err instanceof Error ? err.message : 'Não foi possível carregar o diagnóstico.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  // Mensagem de confirmação vinda do processamento do diagnóstico.
  useEffect(() => {
    if (!user || !data) return;
    let active = true;
    api
      .storefrontAdmin()
      .then(async ({ settings, products }) => {
        if (!active) return;
        setStorefront(settings);

        if (products.length) {
          saveMenuCatalog(data.business.id, products);
          return;
        }
        if (!data.access.permissions.includes('menu')) return;

        const published = await api.saveStorefrontCatalog(loadMenuCatalog(data.business.id));
        if (active) saveMenuCatalog(data.business.id, published);
      })
      .catch(() => {
        // O painel continua utilizável mesmo se o link público estiver indisponível.
      });
    return () => {
      active = false;
    };
  }, [data?.business.id, user]);

  useEffect(() => {
    const state = location.state as { notice?: string } | null;
    if (state?.notice) setNotice(state.notice);
  }, [location.state]);

  // O pequeno atraso garante que o navegador pinte o estado inicial antes da transição.
  useEffect(() => {
    if (!data) return;
    const timer = window.setTimeout(() => setBarsReady(true), 80);
    return () => {
      window.clearTimeout(timer);
      setBarsReady(false);
    };
  }, [data]);

  useEffect(() => {
    if (!data || periodFrom || periodTo || !allowedArea(data.access.permissions, 'visao-geral')) return;
    const today = saoPauloDay(new Date());
    const initialTo = data.diagnostic.orders?.to || today;
    const initialFrom = data.diagnostic.orders?.from || `${initialTo.slice(0, 8)}01`;
    setPeriodFrom(initialFrom);
    setPeriodTo(initialTo);
    setPeriodLoading(true);
    api
      .salesPeriod(data.business.id, initialFrom, initialTo)
      .then(setSalesPeriod)
      .catch((err) => setPeriodError(err instanceof Error ? err.message : 'Não foi possível carregar o período.'))
      .finally(() => setPeriodLoading(false));
  }, [data, periodFrom, periodTo]);

  // Ctrl+K / ⌘K abre a busca de módulos de qualquer tela do painel.
  const hasData = Boolean(data);
  useEffect(() => {
    if (!hasData) return;
    const openSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [hasData]);

  useEffect(() => {
    if (!accountOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [accountOpen]);

  const save = async (payload: Partial<Business>) => {
    if (!data) return;
    setError('');
    setSaving(true);
    try {
      const next = await api.updateBusiness(data.business.id, payload);
      setData({ ...data, business: next.business, diagnostic: next.diagnostic });
      setEditing(false);
      setNotice('Dados atualizados e diagnóstico recalculado.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      setError(err instanceof Error ? err.message : 'Erro ao atualizar.');
    } finally {
      setSaving(false);
    }
  };

  const updateAvatar = async (avatarUrl: string) => {
    if (!data) return;
    const profile = await api.updateProfile({ avatarUrl });
    setData((current) => (current ? { ...current, user: { ...current.user, ...profile.user } } : current));
  };

  const updateLocation = async (location: Pick<Business, 'city' | 'state'>) => {
    if (!data) return;
    const next = await api.updateBusiness(data.business.id, location);
    setData((current) => (current ? { ...current, business: next.business, diagnostic: next.diagnostic } : current));
  };

  const updateIntegrations = async (channels: Partial<Pick<Business, 'instagram' | 'whatsapp'>>) => {
    if (!data) return;
    const next = await api.updateBusiness(data.business.id, channels);
    setData((current) => (current ? { ...current, business: next.business, diagnostic: next.diagnostic } : current));
  };

  const toggleEditing = () => {
    setError('');
    setEditing((current) => !current);
  };

  const editFromAccount = () => {
    setAccountOpen(false);
    setNavOpen(false);
    setAccountView(true);
    setHomeView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setSelectedAgentId(null);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const kitchenOpened = useRef(false);
  useEffect(() => {
    if (!data || kitchenOpened.current || data.access.teamRole !== 'kitchen') return;
    kitchenOpened.current = true;
    setOperationsModule('kds');
    setHomeView(false);
  }, [data]);

  const goHome = () => {
    setHomeView(true);
    setAccountView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setNavOpen(false);
    setActiveSection('visao-geral');
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const openModuleEntry = (entry: ModuleEntry) => {
    if (data && !allowedArea(data.access.permissions, entryArea(entry))) return;
    const { action } = entry;
    if (action.kind === 'view') openOperationalView(action.view);
    else if (action.kind === 'module') openOperationsModule(action.module);
    else if (action.kind === 'section') goToSection(action.id);
    else if (action.kind === 'agent') openAgent(action.agent);
    else if (action.kind === 'account') editFromAccount();
    else navigate('/planos');
  };

  const leaveAccount = () => {
    signOut();
    navigate('/login', { replace: true });
  };

  const importOrders = async (csv: string) => {
    if (!data) throw new Error('O painel ainda não foi carregado.');
    const result = await api.importOrders(data.business.id, csv);
    setData({ ...data, diagnostic: result.diagnostic });
    setNotice(
      `${result.imported} pedido${result.imported === 1 ? '' : 's'} importado${result.imported === 1 ? '' : 's'} e diagnóstico recalculado.`
    );
    return result;
  };

  const goToSection = (id: string) => {
    if (data && !allowedArea(data.access.permissions, id)) return;
    setAccountView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setActiveSection(id);
    setNavOpen(false);
    setHomeView(false);
    // Vindo do Início, a seção ainda não está na tela: rola depois de desenhar.
    window.setTimeout(() => smoothScrollTo(id), 0);
  };

  const openOperationalView = (view: 'whatsapp' | 'pdv' | 'delivery' | 'printer') => {
    if (data && !allowedArea(data.access.permissions, view)) return;
    setWhatsAppView(view === 'whatsapp');
    setPdvView(view === 'pdv');
    setDeliveryAreasView(view === 'delivery');
    setPrinterView(view === 'printer');
    setHomeView(false);
    setOperationsModule(null);
    setAccountView(false);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setNavOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const openOperationsModule = (module: OperationsModule) => {
    setOperationsModule(module);
    setHomeView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setAccountView(false);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setNavOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const openAgent = (agentId: AgentId) => {
    const agent = data?.access.agents.find((item) => item.id === agentId);
    if (!agent?.available) {
      navigate('/planos');
      return;
    }
    setActiveSection('equipe');
    setSelectedAgentId(agentId);
    setHomeView(false);
    setAiTeamOpen(true);
    setAccountView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setNavOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const applySalesPeriod = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!data) return;
    if (!periodFrom || !periodTo) return setPeriodError('Escolha a data inicial e a data final.');
    if (periodFrom > periodTo) return setPeriodError('A data inicial deve ser anterior à data final.');
    setPeriodLoading(true);
    setPeriodError('');
    try {
      setSalesPeriod(await api.salesPeriod(data.business.id, periodFrom, periodTo));
    } catch (err) {
      setPeriodError(err instanceof Error ? err.message : 'Não foi possível carregar o período.');
    } finally {
      setPeriodLoading(false);
    }
  };

  // Toda troca de tela (Início, módulos, PDV, conta, agentes) entra com a mesma transição curta.
  const viewKey = accountView
    ? 'account'
    : whatsappView
      ? 'whatsapp'
      : pdvView
        ? 'pdv'
        : deliveryAreasView
          ? 'delivery'
          : printerView
            ? 'printer'
            : operationsModule
              ? `module:${operationsModule}`
              : selectedAgentId
                ? `agent:${selectedAgentId}`
                : homeView
                  ? 'home'
                  : 'overview';
  const mainRef = useRef<HTMLElement>(null);
  const shownView = useRef('');
  useLayoutEffect(() => {
    if (!mainRef.current) return;
    if (shownView.current && shownView.current !== viewKey) animateViewEntrance(mainRef.current);
    shownView.current = viewKey;
  }, [viewKey, loading]);

  if (loading) return <DashboardSkeleton />;

  // Falha real de carregamento: nunca deixar o usuário preso sem ação possível.
  if (!data) {
    return (
      <main className="loader">
        <div className="loader-box">
          <h1>Não conseguimos carregar seu diagnóstico</h1>
          <p>{error || 'Tente novamente em instantes.'}</p>
          <div className="loader-actions">
            <Button onClick={() => window.location.reload()}>Tentar de novo</Button>
            <Button
              secondary
              onClick={() => {
                signOut();
                navigate('/login', { replace: true });
              }}
            >
              Entrar novamente
            </Button>
          </div>
        </div>
      </main>
    );
  }

  const { business, diagnostic, access } = data;
  const initials = data.user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const planSituation = describePlan(access);
  const metrics: [string, string, number | null][] = [
    [
      'Faturamento',
      salesPeriod ? money(salesPeriod.current.revenue) : money(business.monthlyRevenue),
      salesPeriod ? percentChange(salesPeriod.current.revenue, salesPeriod.previous.revenue) : null
    ],
    [
      'Pedidos',
      salesPeriod ? String(salesPeriod.current.orders) : `${business.monthlyOrders}/mês`,
      salesPeriod ? percentChange(salesPeriod.current.orders, salesPeriod.previous.orders) : null
    ],
    [
      'Ticket médio',
      salesPeriod ? money(salesPeriod.current.averageTicket) : money(business.averageTicket),
      salesPeriod ? percentChange(salesPeriod.current.averageTicket, salesPeriod.previous.averageTicket) : null
    ],
    ['Anúncios', money(business.monthlyAdsInvestment), null],
    ['Meta', business.goal, null]
  ];
  const selectedAgent = selectedAgentId ? access.agents.find((agent) => agent.id === selectedAgentId) : undefined;
  const storefrontUrl = preview.publicUrl;

  return (
    <div className="system-desktop">
      <div className="system-window">
        <WindowChrome title="MaisPedidos" context={business.name} themeToggle>
          <OrderNotificationMonitor businessId={business.id} onOpenOrders={() => openOperationalView('pdv')} />
          <AutoPrintStation businessId={business.id} businessName={business.name} />
        </WindowChrome>
        <div
          className={`app-shell ${navOpen ? 'nav-open' : ''} ${accountView ? 'account-mode' : ''} ${navCompact ? 'nav-compact' : ''}`}
        >
          <button
            type="button"
            className={`nav-backdrop ${navOpen ? 'is-visible' : ''}`}
            aria-label="Fechar menu"
            tabIndex={navOpen ? 0 : -1}
            onClick={() => setNavOpen(false)}
          />
          {!accountView && (
            <DashboardSidebar
              data={data}
              initials={initials}
              hasOrders={Boolean(diagnostic.orders)}
              activeSection={activeSection}
              accountView={accountView}
              whatsappView={whatsappView}
              pdvView={pdvView}
              deliveryAreasView={deliveryAreasView}
              printerView={printerView}
              operationsModule={operationsModule}
              selectedAgentId={selectedAgentId}
              aiTeamOpen={aiTeamOpen}
              accountOpen={accountOpen}
              counters={moduleCounters}
              compact={navCompact}
              onToggleCompact={() => toggleNavCompact()}
              onOpenSearch={() => {
                setNavOpen(false);
                setSearchOpen(true);
              }}
              // No menu recolhido, a equipe de IA e a conta precisam do menu aberto para aparecer.
              onToggleAiTeam={() => {
                if (navCompact) {
                  toggleNavCompact(false);
                  setAiTeamOpen(true);
                } else setAiTeamOpen((current) => !current);
                setNavOpen(false);
              }}
              onToggleAccount={() => {
                if (navCompact) {
                  toggleNavCompact(false);
                  setAccountOpen(true);
                } else setAccountOpen((current) => !current);
              }}
              onGoToSection={goToSection}
              onOpenAgent={openAgent}
              homeView={homeView}
              onGoHome={goHome}
              onOpenModuleEntry={openModuleEntry}
              onOpenPlans={() => navigate('/planos')}
              onEditFromAccount={editFromAccount}
              onLeave={leaveAccount}
            />
          )}
          <main
            ref={mainRef}
            className={`dashboard ${accountView ? 'account-dashboard' : ''} ${whatsappView ? 'whatsapp-dashboard' : ''} ${pdvView ? 'pdv-dashboard' : ''} ${deliveryAreasView ? 'delivery-areas-dashboard' : ''} ${printerView ? 'printer-dashboard' : ''} ${operationsModule ? 'operations-module-dashboard' : ''} ${selectedAgent ? 'agent-dashboard' : ''} ${homeView && !accountView && !whatsappView && !pdvView && !deliveryAreasView && !printerView && !operationsModule && !selectedAgent ? 'home-dashboard' : ''}`}
          >
            {data.user.emailPending && <EmailConfirmBanner email={data.user.email} />}
            <PlanBanner access={access} />
            <Suspense fallback={<PanelFallback />}>
              {accountView ? (
                <AccountSettings
                  data={data}
                  initials={initials}
                  canManage={access.permissions.includes('settings')}
                  canSeePlan={access.permissions.includes('team')}
                  onBack={goHome}
                  onAvatarChange={updateAvatar}
                  onLocationChange={updateLocation}
                  onIntegrationsChange={updateIntegrations}
                />
              ) : whatsappView ? (
                <WhatsAppPanel />
              ) : pdvView ? (
                <PdvPanel businessId={business.id} businessName={business.name} />
              ) : deliveryAreasView ? (
                <DeliveryAreasPanel
                  businessId={business.id}
                  location={[business.city, business.state].filter(Boolean).join(' · ')}
                />
              ) : printerView ? (
                <PrinterPanel businessId={business.id} businessName={business.name} phone={business.whatsapp} />
              ) : operationsModule ? (
                <OperationsModulePanel module={operationsModule} business={business} access={access} onBack={goHome} />
              ) : selectedAgent ? (
                <AgentChat key={selectedAgent.id} agent={selectedAgent} businessName={business.name} onBack={goHome} />
              ) : homeView || !allowedArea(access.permissions, 'visao-geral') ? (
                <>
                  {access.permissions.includes('reports') && (
                    <MilestoneCard businessId={business.id} businessName={business.name} />
                  )}
                  <HomeLauncher
                    userId={data.user.id}
                    firstName={data.user.name.split(' ')[0]}
                    businessName={business.name}
                    access={access}
                    counters={moduleCounters}
                    lowStock={lowStock}
                    onOpen={openModuleEntry}
                    onOpenMenu={() => setNavOpen((current) => !current)}
                  />
                </>
              ) : (
                <>
                  <header>
                    <div>
                      <p className="eyebrow">{business.name.toUpperCase()}</p>
                      <h1>
                        Olá, {data.user.name.split(' ')[0]} <span aria-hidden="true">👋</span>
                      </h1>
                      <p>Veja onde seu delivery pode ganhar mais força.</p>
                    </div>
                    <div className="header-actions">
                      <button
                        type="button"
                        className="nav-toggle"
                        aria-expanded={navOpen}
                        aria-controls="dashboard-nav"
                        onClick={() => setNavOpen((current) => !current)}
                      >
                        <span aria-hidden="true">
                          <Icon name="menu" />
                        </span>{' '}
                        Menu
                      </button>
                      {storefrontUrl && (
                        <>
                          <button
                            type="button"
                            className="button secondary dashboard-storefront-test"
                            onClick={() => preview.openPreview()}
                          >
                            <span aria-hidden="true">
                              <Icon name="phone" />
                            </span>{' '}
                            Teste no celular
                          </button>
                          <a
                            className="button dashboard-storefront-button"
                            href={storefrontUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span aria-hidden="true">
                              <Icon name="external" />
                            </span>{' '}
                            Abrir cardápio digital
                          </a>
                        </>
                      )}
                      <Button secondary onClick={toggleEditing}>
                        {editing ? 'Cancelar' : 'Atualizar dados'}
                      </Button>
                    </div>
                  </header>
                  {notice && (
                    <p className="notice" role="status">
                      {notice}
                    </p>
                  )}
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                  <section className="access-overview card">
                    <div>
                      <p className="eyebrow">SEU PLANO</p>
                      <h2>{planSituation.title}</h2>
                      <span>{planSituation.detail}</span>
                    </div>
                    <Link className="button secondary" to="/planos">
                      Ver planos
                    </Link>
                  </section>
                  {editing && (
                    <EditForm
                      business={business}
                      issues={diagnostic.issues}
                      saving={saving}
                      onCancel={toggleEditing}
                      onSubmit={save}
                    />
                  )}
                  <CoherenceWarnings issues={diagnostic.issues} />
                  <OrdersImport onImport={importOrders} />
                  <section id="visao-geral" className="overview">
                    <Card className="score-card">
                      <p>DELIVERY SCORE</p>
                      <strong>
                        <AnimatedNumber value={diagnostic.score} />
                        <small>/100</small>
                      </strong>
                      <b>{getScoreClassification(diagnostic.score)}</b>
                      <div className="score-line">
                        <i className={barsReady ? 'is-filled' : ''} style={{ width: `${diagnostic.score}%` }} />
                      </div>
                    </Card>
                    <div className="metric-grid">
                      <form className="sales-period" onSubmit={applySalesPeriod}>
                        <div className="sales-period-title">
                          <span aria-hidden="true">
                            <Icon name="calendar" />
                          </span>
                          <div>
                            <strong>Período das vendas</strong>
                            <small>Compare com o período anterior equivalente.</small>
                          </div>
                        </div>
                        <label>
                          <span>Início</span>
                          <input
                            type="date"
                            value={periodFrom}
                            max={periodTo || undefined}
                            onChange={(event) => {
                              setPeriodFrom(event.target.value);
                              setPeriodError('');
                            }}
                          />
                        </label>
                        <label>
                          <span>Final</span>
                          <input
                            type="date"
                            value={periodTo}
                            min={periodFrom || undefined}
                            onChange={(event) => {
                              setPeriodTo(event.target.value);
                              setPeriodError('');
                            }}
                          />
                        </label>
                        <button type="submit" disabled={periodLoading}>
                          {periodLoading ? 'Carregando…' : 'Aplicar período'}
                        </button>
                        {periodError && (
                          <small className="sales-period-error" role="alert">
                            {periodError}
                          </small>
                        )}
                      </form>
                      {metrics.map(([label, value, comparison], index) => (
                        <Card key={label} className={index < 3 ? 'sales-metric' : ''}>
                          <p>{label}</p>
                          <strong>{value}</strong>
                          {salesPeriod && index < 3 && (
                            <small
                              className={`metric-comparison ${comparison === null ? 'neutral' : comparison >= 0 ? 'positive' : 'negative'}`}
                            >
                              {comparison === null
                                ? 'Sem base no período anterior'
                                : `${comparison >= 0 ? '+' : '−'}${Math.abs(comparison).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% vs. período anterior`}
                            </small>
                          )}
                        </Card>
                      ))}
                    </div>
                  </section>
                  <section id="diagnostico" className="diagnostic">
                    <div>
                      <p className="eyebrow">DIAGNÓSTICO DO DELIVERY</p>
                      <h2>Onde vale colocar energia agora.</h2>
                      <Card className="problem">
                        <span>SEU PRINCIPAL GARGALO</span>
                        <h3>{CATEGORY_LABELS[diagnostic.mainProblem]}</h3>
                        <p>
                          {diagnostic.mainProblem === 'loyalty'
                            ? 'Seu delivery poderia aproveitar melhor quem já comprou. Uma estratégia de recompra aumenta faturamento sem depender apenas de novos clientes.'
                            : 'Este é o ponto que hoje tem maior potencial para destravar resultados consistentes no seu delivery.'}
                        </p>
                      </Card>
                    </div>
                    <Card className="categories">
                      <h3>Notas por área</h3>
                      {Object.entries(diagnostic.categories).map(([key, value], index) => (
                        <div className="bar" key={key}>
                          <span>{CATEGORY_LABELS[key as keyof typeof CATEGORY_LABELS]}</span>
                          <i>
                            <b
                              className={barsReady ? 'is-filled' : ''}
                              style={
                                {
                                  '--bar-width': `${value}%`,
                                  transitionDelay: `${index * 90}ms`
                                } as React.CSSProperties
                              }
                            />
                          </i>
                          <strong>{value}</strong>
                        </div>
                      ))}
                    </Card>
                  </section>
                  {diagnostic.orders && <OrdersInsightsPanel orders={diagnostic.orders} />}
                  <section className="recommendations">
                    <p className="eyebrow">PRÓXIMOS PASSOS</p>
                    <h2>Recomendações para o seu momento.</h2>
                    <div className="three">
                      {diagnostic.recommendations.map((item, index) => (
                        <Card key={item.title}>
                          <i>0{index + 1}</i>
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                        </Card>
                      ))}
                    </div>
                    <Link to="/planos" className="button">
                      Quero melhorar meu delivery
                    </Link>
                  </section>
                </>
              )}
            </Suspense>
          </main>
        </div>
      </div>
      <StorefrontPreviewDialog preview={preview} />
      <CommandPalette open={searchOpen} access={access} onClose={() => setSearchOpen(false)} onOpen={openModuleEntry} />
    </div>
  );
}
