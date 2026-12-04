import { EQUIPE_IA, PLANOS_PUBLICADOS } from '../config/recursos';
import { MarketplaceAdminPanel } from '../components/admin/MarketplaceAdminPanel';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BancoDeDadosPanel } from '../components/admin/BancoDeDadosPanel';
import { EquipeInternaPanel } from '../components/admin/EquipeInternaPanel';
import { MIN_PASSWORD_LENGTH } from '../config/conta';
import { staffRoleLabel, type StaffArea, type StaffRole } from '../config/equipeInterna';
import { useAppSession } from '../context/session';
import { TwoFactorRow } from './dashboard/SecuritySettings';
import { Logo } from '../components/ui';
import { Icon, type IconName } from '../components/Icon';
import { ThemeToggle } from '../components/ThemeToggle';
import { ErrorReportsPanel } from '../components/admin/ErrorReportsPanel';
import { ChamadosPanel } from '../components/admin/ChamadosPanel';
import { CustoIAPanel } from '../components/admin/CustoIAPanel';
import { AssinaturasPanel } from '../components/admin/AssinaturasPanel';
import { NovaContaCliente } from '../components/admin/NovaContaCliente';
import { CoberturaRedePanel, RedeEntregadoresPanel } from '../components/admin/RedeEntregadoresPanel';
import { FechamentoPanel, LojasPanel, VisaoGeralPanel } from '../components/admin/MarketplacePaineis';
import { OperacaoAoVivoPanel } from '../components/admin/OperacaoAoVivoPanel';
import { ConversasDaRedePanel } from '../components/admin/ConversasDaRedePanel';
import { ContatosDoSitePanel } from '../components/admin/ContatosDoSitePanel';
import { RepassesPanel } from '../components/admin/RepassesPanel';
import { FreteRedePanel } from '../components/admin/FreteRedePanel';
import { api, ApiError, type AdminUser } from '../services/api/client';
import { enterSupportSession } from '../services/session/store';
import type { Subscription, SubscriptionPlanId, SubscriptionStatus } from '../types';
import { localDay } from '../utils/coupons';
import { PLAN_NAMES, SOFTWARE_PLANS, TRIAL_DAYS, type SoftwarePlanId } from '../config/planos';
import { securityApi, type AdminUserWithSecurity, type TwoFactorStatus } from '../services/api/security';

/** Blocos de cada conta: o plano do sistema (um por vez) e o serviço de tráfego. */
const SLOTS: { id: 'software' | 'traffic_management'; name: string }[] = [
  { id: 'software', name: 'Plano do sistema' },
  { id: 'traffic_management', name: PLAN_NAMES.traffic_management }
];

const STATUS_LABEL: Record<SubscriptionStatus | 'none' | 'trial', string> = {
  none: 'Não contratado',
  trial: 'Teste grátis',
  pending: 'Aguardando pagamento',
  active: 'Ativo',
  past_due: 'Pagamento atrasado',
  cancelled: 'Cancelado',
  expired: 'Vencido'
};

const formatDay = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');

/** Situação do plano como o cliente vê: ativo com data passada conta como vencido. */
function planStatus(subscriptions: Subscription[], planId: SubscriptionPlanId) {
  const latest = subscriptions
    .filter((item) => item.planId === planId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!latest) return { status: 'none' as const, latest };
  const expired =
    latest.status === 'active' &&
    latest.currentPeriodEndsAt &&
    new Date(latest.currentPeriodEndsAt).getTime() < Date.now();
  return { status: expired ? ('expired' as const) : latest.status, latest };
}

/** Plano do sistema da conta: o ativo, senão o teste grátis, senão o último. */
function softwareStatus(user: AdminUser) {
  const software = user.subscriptions.filter((item) => SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId));
  const active = SOFTWARE_PLANS.map((id) => ({ id, ...planStatus(software, id) })).find(
    (item) => item.status === 'active'
  );
  if (active)
    return {
      planId: active.id as SoftwarePlanId | undefined,
      status: 'active' as SubscriptionStatus | 'none' | 'trial',
      latest: active.latest,
      trialEnds: undefined as number | undefined
    };
  const latest = [...software].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const trialEnds = Date.parse(user.createdAt) + TRIAL_DAYS * 86_400_000;
  if (Date.now() < trialEnds) return { planId: undefined, status: 'trial' as const, latest: undefined, trialEnds };
  const last = latest ? planStatus(software, latest.planId) : { status: 'none' as const, latest: undefined };
  return {
    planId: latest?.planId as SoftwarePlanId | undefined,
    status: last.status as SubscriptionStatus | 'none' | 'trial',
    latest: last.latest,
    trialEnds: undefined
  };
}

function in30Days() {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return localDay(date);
}

type View =
  | 'conversas'
  | 'contatos'
  | 'repasses'
  | 'frete'
  | 'live'
  | 'closing'
  | 'stores'
  | 'couriers'
  | 'coverage'
  | 'overview'
  | 'clients'
  | 'marketplace'
  | 'subscriptions'
  | 'ai-costs'
  | 'support'
  | 'errors'
  | 'database'
  | 'staff';
const VIEW_TITLE: Record<View, string> = {
  conversas: 'Conversas da rede',
  contatos: 'Contatos do site',
  repasses: 'Repasses dos entregadores',
  frete: 'Frete e repasse',
  live: 'Operação ao vivo',
  closing: 'Comissão do mês',
  stores: 'Lojas',
  couriers: 'Verificação de entregadores',
  coverage: 'Cadastros por bairro',
  overview: 'Visão geral',
  clients: 'Clientes e planos',
  marketplace: 'App e comissão',
  subscriptions: 'Assinaturas',
  'ai-costs': 'Custo de IA',
  support: 'Chamados',
  errors: 'Erros do sistema',
  database: 'Banco de dados',
  staff: 'Equipe'
};
const VIEW_ICON: Record<View, IconName> = {
  conversas: 'chat',
  contatos: 'user',
  repasses: 'wallet',
  frete: 'scooter',
  live: 'gauge',
  closing: 'wallet',
  stores: 'store',
  couriers: 'scooter',
  coverage: 'pin',
  overview: 'home',
  clients: 'store',
  marketplace: 'bag',
  subscriptions: 'wallet',
  'ai-costs': 'sparkles',
  support: 'chat',
  errors: 'pulse',
  database: 'database',
  staff: 'users'
};
/** Grupos do menu lateral; cada função só vê as abas dela, e grupo vazio some. */
const GRUPOS: { titulo: string; views: View[] }[] = [
  { titulo: 'Visão geral', views: ['overview'] },
  { titulo: 'Marketplace', views: ['stores', 'closing', 'marketplace', 'subscriptions'] },
  { titulo: 'Rede de entregadores', views: ['live', 'couriers', 'coverage', 'repasses', 'frete'] },
  { titulo: 'Atendimento', views: ['conversas', 'contatos', 'support'] },
  { titulo: 'Sistema', views: ['errors', 'database', 'staff'] }
];
const DIA = 86_400_000;

/** "Bom dia", "Boa tarde" ou "Boa noite" no horário de Brasília. */
function saudacao(now = new Date()) {
  const hora = Number(
    new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(now)
  );
  return hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
}
const hojePorExtenso = () => {
  const texto = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Sao_Paulo'
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]!.toUpperCase())
    .join('');

/** Abas que cada função vê (ver src/config/equipeInterna.ts). O Início é de quem cuida dos planos. */
function viewsFor(areas: StaffArea[]): View[] {
  // Modelo de comissão: planos, assinaturas e custo de IA (herdados de quem vende assinatura) não aparecem.
  const lojas = areas.includes('plans') || areas.includes('stores') || areas.includes('finance');
  return [
    ...(lojas ? (['overview', 'stores'] as const) : []),
    ...(areas.includes('plans') || areas.includes('finance') ? (['closing'] as const) : []),
    ...(areas.includes('finance') ? (['repasses', 'frete'] as const) : []),
    ...(areas.includes('plans') ? (['marketplace'] as const) : []),
    // Volta quando os planos forem publicados (hoje o modelo é só comissão).
    ...(areas.includes('plans') && PLANOS_PUBLICADOS ? (['subscriptions'] as const) : []),
    ...(areas.includes('couriers') ? (['live', 'couriers', 'coverage'] as const) : []),
    ...(areas.includes('support') ? (['conversas', 'contatos', 'support'] as const) : []),
    ...(areas.includes('errors-front') || areas.includes('errors-back') ? (['errors'] as const) : []),
    ...(areas.includes('database') ? (['database'] as const) : []),
    ...(areas.includes('staff') ? (['staff'] as const) : [])
  ];
}

/** Troca de senha do funcionário (ele não tem o painel da loja, onde fica a troca de senha dos clientes). */
function MinhaSenha({ onClose }: { onClose: () => void }) {
  const { user, signIn } = useAppSession();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = String(data.get('newPassword') ?? '');
    if (next !== String(data.get('confirm') ?? '')) return setFeedback('As duas senhas novas não são iguais.');
    setSaving(true);
    setFeedback('');
    try {
      const result = await api.changePassword(String(data.get('currentPassword') ?? ''), next);
      if (user) signIn({ ...user, token: result.token, senhaProvisoria: false });
      setFeedback(result.message);
      window.setTimeout(onClose, 1500);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível alterar a senha.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="admin-nova-conta admin-minha-senha" onSubmit={submit}>
      <label>
        <span>Senha atual</span>
        <input name="currentPassword" type="password" autoComplete="current-password" required autoFocus />
      </label>
      <label>
        <span>Senha nova</span>
        <input
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </label>
      <label>
        <span>Repita a senha nova</span>
        <input name="confirm" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required />
      </label>
      <div className="admin-nova-conta-acoes">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar senha'}
        </button>
        <button type="button" onClick={onClose}>
          Fechar
        </button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </form>
  );
}

/**
 * Painel de administração. O administrador vê tudo; cada funcionário da equipe interna só a área da sua função:
 * atendente cadastra lojas, dev frontend vê os erros do navegador e do app, dev backend os do servidor e o banco.
 */
export function Admin() {
  const { user: sessionUser, signOut } = useAppSession();
  const [me, setMe] = useState<{
    name: string;
    role: 'admin' | StaffRole;
    areas: StaffArea[];
    needsTwoFactor?: boolean;
  } | null>(null);
  const [senhaAberta, setSenhaAberta] = useState(false);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [forbidden, setForbidden] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [until, setUntil] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<Record<string, SoftwarePlanId>>({});
  const [chosenView, setView] = useState<View | null>(null);
  const views = me ? viewsFor(me.areas) : [];
  const view: View | undefined = chosenView && views.includes(chosenView) ? chosenView : views[0];
  const isAdmin = me?.role === 'admin';
  const canPlans = Boolean(me?.areas.includes('plans'));
  // Números do menu lateral: chamados esperando resposta e erros das últimas 24 horas.
  const [chamadosAbertos, setChamadosAbertos] = useState<number | null>(null);
  const [errosRecentes, setErrosRecentes] = useState<number | null>(null);
  // Conversas da rede esperando resposta do atendimento (número no menu).
  const [conversasAguardando, setConversasAguardando] = useState<number | null>(null);
  useEffect(() => {
    if (!me?.areas.includes('support') || me.needsTwoFactor) return;
    api
      .conversasDoSuporte()
      .then(({ conversas }) => setConversasAguardando(conversas.filter((item) => item.aguardando).length))
      .catch(() => undefined);
  }, [me]);
  // Cadastros de entregadores esperando a verificação (número no menu).
  const [redeEmAnalise, setRedeEmAnalise] = useState<number | null>(null);
  useEffect(() => {
    if (!me?.areas.includes('couriers') || me.needsTwoFactor) return;
    api
      .redeFila('em_analise')
      .then(({ contagem: total }) => setRedeEmAnalise(total.em_analise ?? 0))
      .catch(() => undefined);
  }, [me]);
  useEffect(() => {
    if (!me || me.needsTwoFactor) return;
    if (me.areas.includes('support'))
      api
        .adminTickets()
        .then(({ tickets }) => setChamadosAbertos(tickets.filter((ticket) => ticket.status === 'open').length))
        .catch(() => undefined);
    if (me.areas.includes('errors-front') || me.areas.includes('errors-back'))
      api
        .adminErrors()
        .then((reports) =>
          setErrosRecentes(reports.filter((report) => Date.now() - Date.parse(report.lastSeenAt) < DIA).length)
        )
        .catch(() => undefined);
  }, [me]);
  // Contatos novos do "Fale com a gente" do site (número no menu e pílula no topo).
  const [contatosNovos, setContatosNovos] = useState<number | null>(null);
  useEffect(() => {
    if (!me?.areas.includes('support') || me.needsTwoFactor) return;
    api
      .contatosDoSite()
      .then(({ contatos }) => setContatosNovos(contatos.filter((item) => item.situacao === 'novo').length))
      .catch(() => undefined);
  }, [me, view]);
  const contagem: Partial<Record<View, number | null>> = {
    conversas: conversasAguardando,
    contatos: contatosNovos,
    support: chamadosAbertos,
    errors: errosRecentes,
    couriers: redeEmAnalise
  };
  const tituloDa = (item: View) => (item === 'clients' && !canPlans ? 'Lojas cadastradas' : VIEW_TITLE[item]);
  const loadMe = () =>
    api
      .staffMe()
      .then(setMe)
      .catch((reason) => {
        if (reason instanceof ApiError && reason.status === 403)
          setForbidden('Esta área é só para a equipe Delivery das Quebradas.');
        else setError(reason instanceof Error ? reason.message : 'Não foi possível abrir a administração.');
      });
  useEffect(() => {
    void loadMe();
  }, []);
  // Verificação em duas etapas da conta do próprio administrador (recomendação forte).
  const [ownTwoFactor, setOwnTwoFactor] = useState<TwoFactorStatus | null>(null);
  useEffect(() => {
    securityApi
      .twoFactorStatus()
      .then(setOwnTwoFactor)
      .catch(() => undefined);
  }, []);

  const load = () =>
    api
      .adminUsers()
      .then(({ users: list }) => setUsers(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))))
      .catch((reason) => {
        if (reason instanceof ApiError && reason.status === 403)
          setForbidden('Esta área é só para administradores do sistema.');
        else setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os clientes.');
      });

  useEffect(() => {
    if (me && viewsFor(me.areas).includes('clients')) void load();
  }, [me]);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return (users ?? []).filter(
      (user) =>
        !term || `${user.businessName ?? ''} ${user.name} ${user.email}`.toLocaleLowerCase('pt-BR').includes(term)
    );
  }, [search, users]);

  const setPlan = async (
    user: AdminUser,
    planId: SubscriptionPlanId,
    status: SubscriptionStatus,
    key = `${user.id}:${planId}`
  ) => {
    const day = until[key] || in30Days();
    setBusy(key);
    setError('');
    try {
      // O plano vale até o fim do dia escolhido.
      await api.adminSetSubscription(
        user.id,
        planId,
        status,
        status === 'active' ? new Date(`${day}T23:59:59`).toISOString() : undefined
      );
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível alterar o plano.');
    } finally {
      setBusy('');
    }
  };

  const disableTwoFactor = async (user: AdminUser) => {
    if (
      !window.confirm(
        `Desativar a verificação em duas etapas de ${user.email}? Faça isso só depois de confirmar a identidade do cliente (ele perdeu o celular e os códigos de recuperação).`
      )
    )
      return;
    setBusy(`2fa:${user.id}`);
    setError('');
    try {
      await securityApi.adminDisableTwoFactor(user.id);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desativar.');
    } finally {
      setBusy('');
    }
  };

  /** Várias lojas na mesma conta: quantas lojas o cliente pode ter. */
  const changeStoreLimit = async (user: AdminUser, limit: number) => {
    setBusy(`lojas:${user.id}`);
    setError('');
    try {
      await api.setStoreLimit(user.id, limit);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível mudar as lojas.');
    } finally {
      setBusy('');
    }
  };

  /** Acesso de suporte: entra na conta do cliente (2 horas) para configurar por ele. */
  const enterAccount = async (user: AdminUser) => {
    const ok = window.confirm(
      `Entrar na conta de ${user.name} (${user.email}) como suporte?

O que você salvar vale na loja na hora. O acesso dura 2 horas e fica registrado nas Atividades da loja.`
    );
    if (!ok) return;
    setBusy(`suporte:${user.id}`);
    setError('');
    try {
      const result = await api.startSupportSession(user.id);
      if (!enterSupportSession(result.user, result.token, result.expiresAt))
        throw new Error('Não foi possível abrir a conta neste navegador.');
      window.location.assign('/dashboard');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível entrar na conta.');
      setBusy('');
    }
  };

  const passwordLink = async (user: AdminUser) => {
    setBusy(`senha:${user.id}`);
    setError('');
    try {
      const { link } = await api.adminPasswordLink(user.id);
      setLinks((current) => ({ ...current, [user.id]: link }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o link.');
    } finally {
      setBusy('');
    }
  };

  const primeiroNome = (me?.name ?? sessionUser?.name ?? '').split(' ')[0];
  const papel = me ? (isAdmin ? 'Administrador' : staffRoleLabel(me.role as StaffRole)) : '';
  return (
    <main className="admin-page adm-casca">
      <aside className="adm-lateral">
        <Link to="/" className="adm-marca">
          <Logo />
          <small>Central DDQ</small>
        </Link>
        {!forbidden && views.length > 0 && (
          <nav className="adm-menu" aria-label="Seções da administração">
            {GRUPOS.map((grupo) => {
              const itens = grupo.views.filter((item) => views.includes(item));
              if (!itens.length) return null;
              return (
                <div key={grupo.titulo} className="adm-menu-grupo">
                  <span>{grupo.titulo}</span>
                  {itens.map((item) => (
                    <button key={item} type="button" aria-pressed={view === item} onClick={() => setView(item)}>
                      <Icon name={VIEW_ICON[item]} />
                      {tituloDa(item)}
                      {Boolean(contagem[item]) && <b aria-label={`${contagem[item]} pendentes`}>{contagem[item]}</b>}
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>
        )}
        {/* A Central é da equipe da plataforma: não leva ao gestor de uma loja. Senha e saída para todos. */}
        <div className="adm-lateral-rodape">
          <button type="button" onClick={() => setSenhaAberta((open) => !open)}>
            <Icon name="shield" />
            Senha e segurança
          </button>
          <button
            type="button"
            onClick={() => {
              signOut();
              window.location.assign('/central');
            }}
          >
            <Icon name="logout" />
            Sair
          </button>
        </div>
      </aside>

      <div className="adm-conteudo">
        <header className="adm-topo">
          {/* Farol (padrão do gestor): quem está na Central e, em pílulas, o que espera alguém agora. */}
          {me && (
            <div className="adm-farol">
              <i className="adm-farol-avatar" aria-hidden="true">
                {iniciais(me.name)}
              </i>
              <span className="adm-farol-quem">
                <strong>{me.name}</strong>
                <small>
                  <i aria-hidden="true" />
                  Central DDQ · {papel}
                </small>
              </span>
            </div>
          )}
          {me && !me.needsTwoFactor && (
            <div className="adm-sinais" role="status" aria-live="polite">
              {(
                [
                  ['support', chamadosAbertos, 'chamado aberto', 'chamados abertos', 'is-vermelho'],
                  ['conversas', conversasAguardando, 'conversa esperando', 'conversas esperando', 'is-amarelo'],
                  ['contatos', contatosNovos, 'contato do site', 'contatos do site', 'is-amarelo'],
                  ['couriers', redeEmAnalise, 'cadastro para verificar', 'cadastros para verificar', 'is-amarelo'],
                  ['errors', errosRecentes, 'erro nas últimas 24h', 'erros nas últimas 24h', 'is-vermelho-claro']
                ] as const
              )
                .filter(([item, total]) => views.includes(item) && Boolean(total))
                .map(([item, total, um, varios, tom]) => (
                  <button key={item} type="button" className={`adm-sinal ${tom}`} onClick={() => setView(item)}>
                    {total} {total === 1 ? um : varios}
                  </button>
                ))}
              {![chamadosAbertos, conversasAguardando, contatosNovos, redeEmAnalise, errosRecentes].some(Boolean) && (
                <span className="adm-sinal is-verde">✓ Nada esperando resposta</span>
              )}
            </div>
          )}
          {views.includes('stores') ? (
            <label className="adm-busca">
              <Icon name="search" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setView('stores');
                }}
                placeholder="Buscar loja por nome ou e-mail"
                aria-label="Buscar cliente"
              />
            </label>
          ) : (
            <span />
          )}
          <span className="adm-topo-direita">
            <ThemeToggle />
          </span>
        </header>

        <header className="admin-header adm-titulo">
          <div>
            {view === 'overview' ? (
              <>
                <h1>
                  {saudacao()}
                  {primeiroNome ? `, ${primeiroNome}` : ''}
                </h1>
                <p>{hojePorExtenso()}. O marketplace hoje: comissão, lojas e a rede de entregadores.</p>
              </>
            ) : (
              <h1>{view ? tituloDa(view) : 'Administração'}</h1>
            )}
          </div>
        </header>

        {(senhaAberta || sessionUser?.senhaProvisoria) && (
          <section className="admin-senha-provisoria">
            {sessionUser?.senhaProvisoria && (
              <p className="admin-security-alert" role="alert">
                <strong>Você está com a senha provisória.</strong> Troque pela sua agora.
              </p>
            )}
            <MinhaSenha onClose={() => setSenhaAberta(false)} />
            {/* Verificação em duas etapas da própria conta: fica aqui, já que a Central não abre o gestor. */}
            <div className="settings-list">
              <TwoFactorRow />
            </div>
          </section>
        )}

        {forbidden ? (
          <p className="admin-empty">{forbidden}</p>
        ) : me?.needsTwoFactor ? (
          <section className="admin-nova-conta admin-duas-etapas">
            <p className="admin-security-alert" role="alert">
              <strong>Ative a verificação em duas etapas para usar o painel de administração.</strong> Quem vê todas as
              lojas ou o banco precisa dela: mesmo com a senha, ninguém entra sem o código do seu celular.
            </p>
            <div className="settings-list">
              <TwoFactorRow />
            </div>
            <div className="admin-nova-conta-acoes">
              <button type="button" className="primary" onClick={() => void loadMe()}>
                Já ativei, abrir o painel
              </button>
            </div>
          </section>
        ) : !me ? (
          error ? (
            <p className="admin-error" role="alert">
              {error}
            </p>
          ) : (
            <p className="admin-empty ui-loading">Carregando…</p>
          )
        ) : view === 'overview' ? (
          <VisaoGeralPanel
            chamadosAbertos={chamadosAbertos}
            onIr={setView}
            podeMudarComissao={Boolean(me?.areas.includes('plans'))}
            areas={me?.areas ?? []}
          />
        ) : view === 'closing' ? (
          <FechamentoPanel />
        ) : view === 'stores' ? (
          <LojasPanel busca={search} ehAdmin={me?.role === 'admin'} meuId={sessionUser?.id} />
        ) : view === 'conversas' ? (
          <ConversasDaRedePanel aoContar={setConversasAguardando} />
        ) : view === 'frete' ? (
          <FreteRedePanel />
        ) : view === 'repasses' ? (
          <RepassesPanel />
        ) : view === 'contatos' ? (
          <ContatosDoSitePanel />
        ) : view === 'live' ? (
          <OperacaoAoVivoPanel />
        ) : view === 'couriers' ? (
          <>
            <p className="rede-ver-app">
              {/* A conta da equipe entra no app do entregador sem cadastro; o app público não tem esse botão. */}
              <a href="/entregador?equipe=1" target="_blank" rel="noopener">
                Ver o app do entregador com a minha conta
              </a>
            </p>
            <RedeEntregadoresPanel aoContar={setRedeEmAnalise} />
          </>
        ) : view === 'coverage' ? (
          <CoberturaRedePanel />
        ) : view === 'marketplace' ? (
          <MarketplaceAdminPanel />
        ) : view === 'subscriptions' ? (
          <AssinaturasPanel />
        ) : view === 'ai-costs' ? (
          <CustoIAPanel />
        ) : view === 'errors' ? (
          <ErrorReportsPanel />
        ) : view === 'support' ? (
          <ChamadosPanel />
        ) : view === 'database' ? (
          <BancoDeDadosPanel />
        ) : view === 'staff' ? (
          <EquipeInternaPanel />
        ) : (
          <>
            <div className="admin-toolbar">
              {users && (
                <span>
                  {visible.length} de {users.length} contas
                  {canPlans &&
                    ` · ${(users as AdminUserWithSecurity[]).filter((user) => user.twoFactorEnabled).length} com verificação em duas etapas`}
                </span>
              )}
            </div>
            {isAdmin && ownTwoFactor && !ownTwoFactor.enabled && !ownTwoFactor.demo && (
              <p className="admin-security-alert" role="alert">
                <strong>Sua conta de administrador está sem verificação em duas etapas.</strong> Ela dá acesso a todas
                as contas: ative em “Senha e segurança”, no menu ao lado.
              </p>
            )}
            <NovaContaCliente onCriada={() => void load()} />
            {canPlans && (
              <p className="admin-hint">
                Cobrança manual: depois de receber o pagamento (Pix, boleto), escolha o plano e ative até a data paga.
                Cada conta tem um plano do sistema por vez (ativar outro encerra o anterior); o tráfego pago é à parte.
                Ao vencer, o plano para sozinho e os pedidos novos da loja ficam pausados.
              </p>
            )}
            {error && (
              <p className="admin-error" role="alert">
                {error}
              </p>
            )}
            {!users && !error && <p className="admin-empty ui-loading">Carregando…</p>}

            <div className="admin-list">
              {visible.map((user) => (
                <article key={user.id} className="admin-user">
                  <header>
                    <div>
                      <strong>{user.businessName || user.name}</strong>
                      <small>
                        {user.businessName ? `${user.name} · ` : ''}
                        {user.email} · desde {formatDay(user.createdAt)}
                      </small>
                    </div>
                    {canPlans ? (
                      <span className="admin-badges">
                        {user.role === 'admin' && <em className="admin-badge">Administrador</em>}
                        {(user as AdminUserWithSecurity).twoFactorEnabled ? (
                          <em className="admin-badge is-2fa">2FA ativa</em>
                        ) : (
                          <em className="admin-badge is-no-2fa">Sem 2FA</em>
                        )}
                      </span>
                    ) : (
                      <span className="admin-badges">
                        <em className="admin-badge">
                          {user.senhaProvisoria ? 'Ainda não trocou a senha' : 'Já entrou'}
                        </em>
                      </span>
                    )}
                  </header>
                  {user.interests.length > 0 && (
                    <p className="admin-interest">
                      Pediu para contratar:{' '}
                      {user.interests
                        .map((item) => `${PLAN_NAMES[item.planId]} (${formatDay(item.createdAt)})`)
                        .join(', ')}
                    </p>
                  )}
                  {user.printer && (
                    <p
                      className={`admin-impressora${
                        user.printer.driverPaperMm && user.printer.driverPaperMm !== user.printer.paperMm
                          ? ' is-erro'
                          : ''
                      }`}
                    >
                      Impressora: {user.printer.name || 'sem nome'} · comanda em {user.printer.paperMm} mm
                      {user.printer.driverPaperMm
                        ? user.printer.driverPaperMm === user.printer.paperMm
                          ? ' (o driver confirma)'
                          : ` · o driver diz ${user.printer.driverPaperMm} mm: a comanda sai cortada ou estreita`
                        : ' · bobina não informada pelo driver'}
                      {user.printer.autoFixedAt ? ` · corrigida sozinha em ${formatDay(user.printer.autoFixedAt)}` : ''}
                      {` · app ${user.printer.appVersion ?? 'antigo'} · ${formatDay(user.printer.updatedAt)}`}
                    </p>
                  )}
                  {canPlans && (
                    <div className="admin-plans">
                      {SLOTS.map((slot) => {
                        const key = `${user.id}:${slot.id}`;
                        if (slot.id === 'software') {
                          const current = softwareStatus(user);
                          const requested = user.interests.find((item) => item.planId !== 'traffic_management')
                            ?.planId as SoftwarePlanId | undefined;
                          const selected = chosen[user.id] ?? requested ?? current.planId ?? 'essential';
                          const label =
                            current.status === 'trial' && current.trialEnds
                              ? `Teste grátis até ${formatDay(new Date(current.trialEnds).toISOString())}`
                              : `${current.planId ? `${PLAN_NAMES[current.planId]} · ` : ''}${STATUS_LABEL[current.status]}${current.status === 'active' && current.latest?.currentPeriodEndsAt ? ` até ${formatDay(current.latest.currentPeriodEndsAt)}` : ''}`;
                          return (
                            <section key={slot.id} className={`admin-plan is-${current.status}`}>
                              <div>
                                <b>{slot.name}</b>
                                <span>{label}</span>
                              </div>
                              <div className="admin-plan-fields">
                                <label>
                                  <span>Plano</span>
                                  <select
                                    value={selected}
                                    onChange={(event) =>
                                      setChosen((items) => ({
                                        ...items,
                                        [user.id]: event.target.value as SoftwarePlanId
                                      }))
                                    }
                                  >
                                    {SOFTWARE_PLANS.map((id) => (
                                      <option key={id} value={id}>
                                        {PLAN_NAMES[id]}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label>
                                  <span>Ativo até</span>
                                  <input
                                    type="date"
                                    value={until[key] ?? in30Days()}
                                    min={localDay(new Date())}
                                    onChange={(event) => setUntil((items) => ({ ...items, [key]: event.target.value }))}
                                  />
                                </label>
                              </div>
                              <div className="admin-actions">
                                <button
                                  type="button"
                                  className="primary"
                                  disabled={busy === key}
                                  onClick={() => void setPlan(user, selected, 'active', key)}
                                >
                                  {current.status === 'active' && current.planId === selected ? 'Renovar' : 'Ativar'}
                                </button>
                                {current.status === 'active' && current.planId && (
                                  <button
                                    type="button"
                                    disabled={busy === key}
                                    onClick={() => void setPlan(user, current.planId!, 'past_due', key)}
                                  >
                                    Em atraso
                                  </button>
                                )}
                                {current.status === 'active' && current.planId && (
                                  <button
                                    type="button"
                                    disabled={busy === key}
                                    onClick={() => void setPlan(user, current.planId!, 'cancelled', key)}
                                  >
                                    Cancelar
                                  </button>
                                )}
                              </div>
                            </section>
                          );
                        }
                        const { status, latest } = planStatus(user.subscriptions, slot.id);
                        return (
                          <section key={slot.id} className={`admin-plan is-${status}`}>
                            <div>
                              <b>{slot.name}</b>
                              <span>
                                {STATUS_LABEL[status]}
                                {status === 'active' && latest?.currentPeriodEndsAt
                                  ? ` até ${formatDay(latest.currentPeriodEndsAt)}`
                                  : ''}
                              </span>
                            </div>
                            <label>
                              <span>Ativo até</span>
                              <input
                                type="date"
                                value={until[key] ?? in30Days()}
                                min={localDay(new Date())}
                                onChange={(event) => setUntil((items) => ({ ...items, [key]: event.target.value }))}
                              />
                            </label>
                            <div className="admin-actions">
                              <button
                                type="button"
                                className="primary"
                                disabled={busy === key}
                                onClick={() => void setPlan(user, 'traffic_management', 'active', key)}
                              >
                                {status === 'active' ? 'Renovar' : 'Ativar'}
                              </button>
                              {status !== 'none' && status !== 'cancelled' && (
                                <button
                                  type="button"
                                  disabled={busy === key}
                                  onClick={() => void setPlan(user, 'traffic_management', 'past_due', key)}
                                >
                                  Em atraso
                                </button>
                              )}
                              {status !== 'none' && status !== 'cancelled' && (
                                <button
                                  type="button"
                                  disabled={busy === key}
                                  onClick={() => void setPlan(user, 'traffic_management', 'cancelled', key)}
                                >
                                  Cancelar
                                </button>
                              )}
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  )}
                  <footer>
                    {canPlans && !user.teamRole && (
                      <label className="admin-store-limit">
                        <span>Lojas na conta</span>
                        <select
                          value={user.storeLimit ?? 1}
                          disabled={busy === `lojas:${user.id}`}
                          onChange={(event) => void changeStoreLimit(user, Number(event.target.value))}
                        >
                          {[1, 2, 3, 4, 5, 6, 8, 10].map((count) => (
                            <option key={count} value={count}>
                              {count === 1 ? '1 loja' : `até ${count} lojas`}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {canPlans && !user.teamRole && !user.staffRole && user.role !== 'admin' && (
                      <button
                        type="button"
                        className="admin-support-enter"
                        disabled={busy === `suporte:${user.id}`}
                        onClick={() => void enterAccount(user)}
                      >
                        Entrar na conta (suporte)
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy === `senha:${user.id}`}
                      onClick={() => void passwordLink(user)}
                    >
                      Gerar link para redefinir a senha
                    </button>
                    {canPlans && (user as AdminUserWithSecurity).twoFactorEnabled && (
                      <button
                        type="button"
                        disabled={busy === `2fa:${user.id}`}
                        onClick={() => void disableTwoFactor(user)}
                      >
                        Desativar 2FA (perdeu o celular)
                      </button>
                    )}
                    {links[user.id] && (
                      <span className="admin-link">
                        <input
                          readOnly
                          value={links[user.id]}
                          onFocus={(event) => event.target.select()}
                          aria-label="Link de redefinição"
                        />
                        <button type="button" onClick={() => void navigator.clipboard?.writeText(links[user.id])}>
                          Copiar
                        </button>
                        <small>Vale por 1 hora. Envie ao cliente pelo WhatsApp.</small>
                      </span>
                    )}
                  </footer>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
