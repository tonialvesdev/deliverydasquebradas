import { Suspense, useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react';
import { saoPauloDay } from '../utils/orderStatus';
import { useLocation, useNavigate } from 'react-router-dom';
import { AppBar, Button } from '../components/ui';
import { AutoPrintStation } from '../components/pedidos/AutoPrintStation';
import { OrderNotificationMonitor } from '../components/pedidos/OrderNotificationMonitor';
import { PanelFallback } from '../components/PanelFallback';
import { OfflineGuard } from '../components/OfflineGuard';
import { LICENSE_MESSAGES } from '../utils/licencaOffline';
import { lazyNamed } from '../utils/lazyNamed';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
import { useAppSession } from '../context/session';
import { api, ApiError } from '../services/api/client';
import type { AgentId, Business, DashboardData, SalesPeriodSummary, StorefrontSettings } from '../types';
import { smoothScrollTo } from '../utils/scroll';
import { loadMenuCatalog, saveMenuCatalog } from '../services/menuCatalog';
import { DashboardSidebar } from './dashboard/DashboardSidebar';
import { EmailConfirmBanner } from './dashboard/EmailConfirmBanner';
import { SENHA_TROCADA, SenhaProvisoriaBanner } from './dashboard/SenhaProvisoriaBanner';
import { SuporteBanner } from './dashboard/SuporteBanner';
import { PlanBanner } from './dashboard/PlanBanner';
import { HomeLauncher } from './dashboard/HomeLauncher';
import { Novidades } from './dashboard/Novidades';
import { allowedArea, entryArea, type ModuleEntry } from './dashboard/moduleCatalog';
import {
  searchForEntry,
  searchForModuleId,
  VIEW_PARAM,
  viewFromSearch,
  viewKey as keyOfView
} from './dashboard/dashboardView';
import { useModuleCounters } from './dashboard/moduleCounters';
import { CommandPalette } from './dashboard/CommandPalette';
import { describePlan } from '../config/planos';
import { animateViewEntrance } from '../utils/transicoes';
import { money, percentChange } from './dashboard/format';
import { StorefrontPreviewDialog } from './dashboard/StorefrontPreviewDialog';
import { useStorefrontPreview } from './dashboard/useStorefrontPreview';

// Cada módulo é baixado só quando aberto (PDV, mapa de entregas, CRM…): o painel abre bem mais leve.
const GestorPedidos = lazyNamed(() => import('../components/gestor/GestorPedidos'), 'GestorPedidos');
const DeliveryAreasPanel = lazyNamed(
  () => import('../components/configuracoes/DeliveryAreasPanel'),
  'DeliveryAreasPanel'
);
const PrinterPanel = lazyNamed(() => import('../components/configuracoes/PrinterPanel'), 'PrinterPanel');
const OperationsModulePanel = lazyNamed(() => import('../components/OperationsModulePanel'), 'OperationsModulePanel');
const AccountSettings = lazyNamed(() => import('./dashboard/AccountSettings'), 'AccountSettings');

export function Dashboard() {
  const { user, signOut } = useAppSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<DashboardData | null>(null);
  // Trocou a senha em Minha conta: tira o aviso de senha provisória sem recarregar o painel.
  useEffect(() => {
    const limpar = () =>
      setData((atual) =>
        atual?.user.senhaProvisoria ? { ...atual, user: { ...atual.user, senhaProvisoria: false } } : atual
      );
    window.addEventListener(SENHA_TROCADA, limpar);
    return () => window.removeEventListener(SENHA_TROCADA, limpar);
  }, []);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Abertura (index.html): com o painel carregado (ou com o aviso de erro na tela), a comanda é destacada.
  const painelPronto = Boolean(data) || Boolean(error);
  useEffect(() => {
    if (painelPronto) window.deliverydqAbertura?.pronto('painel');
  }, [painelPronto]);
  const [notice, setNotice] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [aiTeamOpen, setAiTeamOpen] = useState(false);
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [salesPeriod, setSalesPeriod] = useState<SalesPeriodSummary | null>(null);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [periodError, setPeriodError] = useState('');
  // A tela aberta vem do endereço (/dashboard?tela=pdv): recarregar mantém a tela e o botão Voltar
  // do navegador retorna à anterior. Sem parâmetro é o Início, a primeira tela depois do login.
  const { view, entry: activeEntry } = useMemo(
    () => viewFromSearch(location.search, data?.access),
    [location.search, data?.access]
  );
  const viewKey = keyOfView(view);
  const overviewSection = view.kind === 'overview' ? view.section : '';
  const [storefront, setStorefront] = useState<StorefrontSettings | null>(null);
  const preview = useStorefrontPreview(storefront);
  // Só anima as barras depois que o negócio apareceu: a largura sai de 0 para o valor real.
  const [barsReady, setBarsReady] = useState(false);
  const { counters: moduleCounters, lowStock } = useModuleCounters(data?.access);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newsOpen, setNewsOpen] = useState(false);
  // Menu recolhido (só ícones), lembrado neste navegador.
  const [navCompact, setNavCompact] = useState(() => {
    try {
      return window.localStorage.getItem('deliverydq:menu-compacto') === '1';
    } catch {
      return false;
    }
  });
  const toggleNavCompact = (value = !navCompact) => {
    setNavCompact(value);
    try {
      window.localStorage.setItem('deliverydq:menu-compacto', value ? '1' : '0');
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

  const updateLocation = async (location: Pick<Business, 'name' | 'city' | 'state'>) => {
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

  /** Vai para uma tela do painel. O mesmo endereço não entra duas vezes no histórico: só rola até o topo ou a seção. */
  const openSearch = (search: string) => {
    if (search === location.search) {
      if (overviewSection) smoothScrollTo(overviewSection, 24, false);
      else window.scrollTo({ top: 0, behavior: 'smooth' });
      setNavOpen(false);
      return;
    }
    navigate({ pathname: '/dashboard', search });
  };

  const goHome = () => openSearch('');

  const editFromAccount = () => {
    setAccountOpen(false);
    openSearch(searchForModuleId('account'));
  };

  const openAgent = (agentId: AgentId) => {
    const agent = data?.access.agents.find((item) => item.id === agentId);
    if (!agent?.available) {
      navigate('/planos');
      return;
    }
    openSearch(searchForModuleId('ai-team', agentId));
  };

  const openModuleEntry = (entry: ModuleEntry) => {
    if (data && !allowedArea(data.access.permissions, entryArea(entry))) return;
    if (entry.action.kind === 'plans') navigate('/planos');
    else if (entry.action.kind === 'agent') openAgent(entry.action.agent);
    else openSearch(searchForEntry(entry));
  };

  // Cozinha: quem só cuida do preparo chega direto na tela dela. Vale só na chegada; se a pessoa
  // já veio com o endereço de uma tela (ou voltou ao Início depois), fica onde escolheu.
  const kitchenOpened = useRef(false);
  const kitchenRole = data?.access.teamRole === 'kitchen';
  useEffect(() => {
    if (!kitchenRole || kitchenOpened.current) return;
    kitchenOpened.current = true;
    if (!new URLSearchParams(window.location.search).has(VIEW_PARAM))
      navigate({ pathname: '/dashboard', search: searchForModuleId('kds') }, { replace: true });
  }, [kitchenRole, navigate]);

  // Ao trocar de tela: fecha o menu do celular e o da conta, e começa do topo (ou da seção pedida).
  useEffect(() => {
    if (!hasData) return;
    setNavOpen(false);
    setAccountOpen(false);
    setAiTeamOpen(viewKey.startsWith('agent:'));
    // Depois de desenhar: vindo de outra tela, a seção ainda não está na página.
    const timer = window.setTimeout(() => {
      if (overviewSection) smoothScrollTo(overviewSection, 24, false);
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hasData, viewKey, overviewSection]);

  // Cada tela com o seu título de aba: dá para distinguir PDV, Cozinha e Caixa abertos lado a lado.
  const selectedAgentName =
    view.kind === 'agent'
      ? data?.access.agents.find((agent) => agent.id === view.agent)?.name.split(/\s+—\s+/)[0]
      : undefined;
  const screenName = selectedAgentName ?? activeEntry?.label ?? 'Início';
  useEffect(() => {
    document.title = `${screenName} · Delivery das Quebradas`;
    return () => {
      document.title = 'Delivery das Quebradas';
    };
  }, [screenName]);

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
          <h1>
            {/* Uso sem internet negado (licença vencida, conta suspensa, relógio atrasado): o título diz o que fazer. */}
            {error === LICENSE_MESSAGES.blocked
              ? 'Acesso suspenso'
              : Object.values(LICENSE_MESSAGES).includes(error)
                ? 'Conecte-se à internet'
                : 'Não conseguimos carregar seu diagnóstico'}
          </h1>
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
  const selectedAgent = view.kind === 'agent' ? access.agents.find((agent) => agent.id === view.agent) : undefined;
  const accountView = view.kind === 'account';
  const viewClass = {
    home: 'home-dashboard',
    overview: '',
    account: 'account-dashboard',
    whatsapp: 'whatsapp-dashboard',
    pdv: 'pdv-dashboard',
    delivery: 'delivery-areas-dashboard',
    printer: 'printer-dashboard',
    module: 'operations-module-dashboard',
    agent: 'agent-dashboard'
  }[view.kind];
  const storefrontUrl = preview.publicUrl;

  return (
    <div className="system-desktop">
      <div className="system-window">
        <AppBar
          store={business.name}
          screen={screenName}
          // Na conta não há menu lateral: o botão só aparece onde ele existe.
          onMenu={accountView ? undefined : () => setNavOpen((current) => !current)}
          menuOpen={navOpen}
        >
          <OrderNotificationMonitor
            businessId={business.id}
            onOpenOrders={() => openSearch(searchForModuleId('pdv'))}
          />
          {/* No acesso de suporte, o computador do administrador não imprime as comandas da loja. */}
          {!user?.support && <AutoPrintStation businessId={business.id} businessName={business.name} />}
        </AppBar>
        <OfflineGuard />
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
              activeId={activeEntry?.id ?? null}
              homeActive={view.kind === 'home'}
              selectedAgentId={view.kind === 'agent' ? view.agent : null}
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
              onOpenAgent={openAgent}
              onGoHome={goHome}
              onOpenModuleEntry={openModuleEntry}
              onOpenPlans={() => navigate('/planos')}
              onEditFromAccount={editFromAccount}
              onLeave={leaveAccount}
            />
          )}
          <main ref={mainRef} className={`dashboard ${viewClass}`}>
            {/* Avisos da fila de impressão (AutoPrintStation): no topo da tela, sem cobrir botões. */}
            <div id="dashboard-alerts" />
            {data.user.emailPending && <EmailConfirmBanner email={data.user.email} />}
            {user?.support && <SuporteBanner storeName={business.name} expiresAt={user.support.expiresAt} />}
            {data.user.senhaProvisoria && !accountView && !user?.support && (
              <SenhaProvisoriaBanner onTrocar={editFromAccount} />
            )}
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
                  onBusinessChange={(business) => setData((current) => (current ? { ...current, business } : current))}
                />
              ) : view.kind === 'pdv' ? (
                <GestorPedidos businessId={business.id} businessName={business.name} />
              ) : view.kind === 'delivery' ? (
                <DeliveryAreasPanel
                  businessId={business.id}
                  location={[business.city, business.state].filter(Boolean).join(' · ')}
                />
              ) : view.kind === 'printer' ? (
                <PrinterPanel businessId={business.id} businessName={business.name} phone={business.whatsapp} />
              ) : view.kind === 'module' ? (
                <OperationsModulePanel
                  module={view.module}
                  business={business}
                  access={access}
                  onBack={goHome}
                  profilePhoto={data.user.avatarUrl}
                />
              ) : (
                <HomeLauncher
                  userId={data.user.id}
                  firstName={data.user.name.split(' ')[0]}
                  access={access}
                  counters={moduleCounters}
                  lowStock={lowStock}
                  onOpen={openModuleEntry}
                  onNews={() => setNewsOpen(true)}
                />
              )}
            </Suspense>
          </main>
        </div>
      </div>
      <StorefrontPreviewDialog preview={preview} />
      {data && (
        <Novidades
          userId={data.user.id}
          accountCreatedAt={data.user.createdAt}
          isAdmin={data.user.role === 'admin'}
          open={newsOpen}
          onClose={() => setNewsOpen(false)}
        />
      )}
      <CommandPalette open={searchOpen} access={access} onClose={() => setSearchOpen(false)} onOpen={openModuleEntry} />
    </div>
  );
}
