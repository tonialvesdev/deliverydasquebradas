import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import { api, ApiError, type AdminUser } from '../services/api/client';
import type { Subscription, SubscriptionPlanId, SubscriptionStatus } from '../types';
import { localDay } from '../utils/coupons';

const PLANS: { id: SubscriptionPlanId; name: string }[] = [
  { id: 'crm_ai', name: 'CRM AI PRO' },
  { id: 'traffic_management', name: 'Gestão de tráfego' },
];

const STATUS_LABEL: Record<SubscriptionStatus | 'none', string> = {
  none: 'Não contratado', pending: 'Aguardando pagamento', active: 'Ativo', past_due: 'Pagamento atrasado', cancelled: 'Cancelado', expired: 'Vencido',
};

const formatDay = (iso?: string) => iso ? new Date(iso).toLocaleDateString('pt-BR') : '';

/** Situação do plano como o cliente vê: ativo com data passada conta como vencido. */
function planStatus(subscriptions: Subscription[], planId: SubscriptionPlanId) {
  const latest = subscriptions.filter((item) => item.planId === planId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!latest) return { status: 'none' as const, latest };
  const expired = latest.status === 'active' && latest.currentPeriodEndsAt && new Date(latest.currentPeriodEndsAt).getTime() < Date.now();
  return { status: expired ? 'expired' as const : latest.status, latest };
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

  const load = () => api.adminUsers().then(({ users: list }) => setUsers(list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))).catch((reason) => {
    if (reason instanceof ApiError && reason.status === 403) setForbidden('Esta área é só para administradores do sistema.');
    else setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os clientes.');
  });

  useEffect(() => { void load(); }, []);

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return (users ?? []).filter((user) => !term || `${user.name} ${user.email}`.toLocaleLowerCase('pt-BR').includes(term));
  }, [search, users]);

  const setPlan = async (user: AdminUser, planId: SubscriptionPlanId, status: SubscriptionStatus) => {
    const key = `${user.id}:${planId}`;
    const day = until[key] || in30Days();
    setBusy(key); setError('');
    try {
      // O plano vale até o fim do dia escolhido.
      await api.adminSetSubscription(user.id, planId, status, status === 'active' ? new Date(`${day}T23:59:59`).toISOString() : undefined);
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível alterar o plano.'); }
    finally { setBusy(''); }
  };

  const passwordLink = async (user: AdminUser) => {
    setBusy(`senha:${user.id}`); setError('');
    try {
      const { link } = await api.adminPasswordLink(user.id);
      setLinks((current) => ({ ...current, [user.id]: link }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o link.'); }
    finally { setBusy(''); }
  };

  return (
    <main className="admin-page">
      <header className="admin-header">
        <Link to="/dashboard" className="admin-logo"><Logo /></Link>
        <div><p className="eyebrow">Administração</p><h1>Clientes e planos</h1></div>
        <Link to="/dashboard" className="admin-back">‹ Voltar ao painel</Link>
      </header>

      {forbidden ? <p className="admin-empty">{forbidden}</p> : <>
        <div className="admin-toolbar">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome ou e-mail" aria-label="Buscar cliente" />
          {users && <span>{visible.length} de {users.length} contas</span>}
        </div>
        <p className="admin-hint">Cobrança manual: depois de receber o pagamento (Pix, boleto), ative o plano até a data paga. Ao vencer, o plano para sozinho.</p>
        {error && <p className="admin-error" role="alert">{error}</p>}
        {!users && !error && <p className="admin-empty">Carregando…</p>}

        <div className="admin-list">
          {visible.map((user) => (
            <article key={user.id} className="admin-user">
              <header>
                <div><strong>{user.name}</strong><small>{user.email} · desde {formatDay(user.createdAt)}</small></div>
                {user.role === 'admin' && <em className="admin-badge">Administrador</em>}
              </header>
              <div className="admin-plans">
                {PLANS.map((plan) => {
                  const { status, latest } = planStatus(user.subscriptions, plan.id);
                  const key = `${user.id}:${plan.id}`;
                  return (
                    <section key={plan.id} className={`admin-plan is-${status}`}>
                      <div><b>{plan.name}</b><span>{STATUS_LABEL[status]}{status === 'active' && latest?.currentPeriodEndsAt ? ` até ${formatDay(latest.currentPeriodEndsAt)}` : ''}</span></div>
                      <label><span>Ativo até</span><input type="date" value={until[key] ?? in30Days()} min={localDay(new Date())} onChange={(event) => setUntil((current) => ({ ...current, [key]: event.target.value }))} /></label>
                      <div className="admin-actions">
                        <button type="button" className="primary" disabled={busy === key} onClick={() => void setPlan(user, plan.id, 'active')}>{status === 'active' ? 'Renovar' : 'Ativar'}</button>
                        {status !== 'none' && status !== 'cancelled' && <button type="button" disabled={busy === key} onClick={() => void setPlan(user, plan.id, 'past_due')}>Em atraso</button>}
                        {status !== 'none' && status !== 'cancelled' && <button type="button" disabled={busy === key} onClick={() => void setPlan(user, plan.id, 'cancelled')}>Cancelar</button>}
                      </div>
                    </section>
                  );
                })}
              </div>
              <footer>
                <button type="button" disabled={busy === `senha:${user.id}`} onClick={() => void passwordLink(user)}>Gerar link para redefinir a senha</button>
                {links[user.id] && <span className="admin-link"><input readOnly value={links[user.id]} onFocus={(event) => event.target.select()} aria-label="Link de redefinição" /><button type="button" onClick={() => void navigator.clipboard?.writeText(links[user.id])}>Copiar</button><small>Vale por 1 hora. Envie ao cliente pelo WhatsApp.</small></span>}
              </footer>
            </article>
          ))}
        </div>
      </>}
    </main>
  );
}
