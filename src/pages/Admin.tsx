import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import { ErrorReportsPanel } from '../components/admin/ErrorReportsPanel';
import { NovaContaCliente } from '../components/admin/NovaContaCliente';
import { api, ApiError, type AdminUser } from '../services/api/client';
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

/** Área do administrador: clientes, planos (cobrança manual) e suporte de senha. */
export function Admin() {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [forbidden, setForbidden] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [until, setUntil] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<Record<string, SoftwarePlanId>>({});
  const [view, setView] = useState<'clients' | 'errors'>('clients');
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
    void load();
  }, []);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return (users ?? []).filter(
      (user) => !term || `${user.name} ${user.email}`.toLocaleLowerCase('pt-BR').includes(term)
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

  return (
    <main className="admin-page">
      <header className="admin-header">
        <Link to="/dashboard" className="admin-logo">
          <Logo />
        </Link>
        <div>
          <p className="eyebrow">Administração</p>
          <h1>{view === 'errors' ? 'Erros do sistema' : 'Clientes e planos'}</h1>
        </div>
        <Link to="/dashboard" className="admin-back">
          ‹ Voltar ao painel
        </Link>
      </header>

      {!forbidden && (
        <nav className="admin-tabs" aria-label="Seções da administração">
          <button type="button" aria-pressed={view === 'clients'} onClick={() => setView('clients')}>
            Clientes e planos
          </button>
          <button type="button" aria-pressed={view === 'errors'} onClick={() => setView('errors')}>
            Erros do sistema
          </button>
        </nav>
      )}

      {forbidden ? (
        <p className="admin-empty">{forbidden}</p>
      ) : view === 'errors' ? (
        <ErrorReportsPanel />
      ) : (
        <>
          <div className="admin-toolbar">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nome ou e-mail"
              aria-label="Buscar cliente"
            />
            {users && (
              <span>
                {visible.length} de {users.length} contas ·{' '}
                {(users as AdminUserWithSecurity[]).filter((user) => user.twoFactorEnabled).length} com verificação em
                duas etapas
              </span>
            )}
          </div>
          {ownTwoFactor && !ownTwoFactor.enabled && !ownTwoFactor.demo && (
            <p className="admin-security-alert" role="alert">
              <strong>Sua conta de administrador está sem verificação em duas etapas.</strong> Ela dá acesso a todas as
              contas: ative em <Link to="/dashboard">Conta → Segurança</Link>.
            </p>
          )}
          <NovaContaCliente onCriada={() => void load()} />
          <p className="admin-hint">
            Cobrança manual: depois de receber o pagamento (Pix, boleto), escolha o plano e ative até a data paga. Cada
            conta tem um plano do sistema por vez (ativar outro encerra o anterior); o tráfego pago é à parte. Ao
            vencer, o plano para sozinho e os pedidos novos da loja ficam pausados.
          </p>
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
                    <strong>{user.name}</strong>
                    <small>
                      {user.email} · desde {formatDay(user.createdAt)}
                    </small>
                  </div>
                  <span className="admin-badges">
                    {user.role === 'admin' && <em className="admin-badge">Administrador</em>}
                    {(user as AdminUserWithSecurity).twoFactorEnabled ? (
                      <em className="admin-badge is-2fa">2FA ativa</em>
                    ) : (
                      <em className="admin-badge is-no-2fa">Sem 2FA</em>
                    )}
                  </span>
                </header>
                {user.interests.length > 0 && (
                  <p className="admin-interest">
                    Pediu para contratar:{' '}
                    {user.interests
                      .map((item) => `${PLAN_NAMES[item.planId]} (${formatDay(item.createdAt)})`)
                      .join(', ')}
                  </p>
                )}
                <div className="admin-plans">
                  {SLOTS.map((slot) => {
                    const key = `${user.id}:${slot.id}`;
                    if (slot.id === 'software') {
                      const current = softwareStatus(user);
                      const requested = user.interests.find((item) => item.planId !== 'traffic_management')?.planId as
                        | SoftwarePlanId
                        | undefined;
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
                                  setChosen((items) => ({ ...items, [user.id]: event.target.value as SoftwarePlanId }))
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
                <footer>
                  <button type="button" disabled={busy === `senha:${user.id}`} onClick={() => void passwordLink(user)}>
                    Gerar link para redefinir a senha
                  </button>
                  {(user as AdminUserWithSecurity).twoFactorEnabled && (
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
    </main>
  );
}
