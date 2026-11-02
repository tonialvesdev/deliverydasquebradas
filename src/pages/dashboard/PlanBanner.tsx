import { Link } from 'react-router-dom';
import type { AccessSummary } from '../../types';
import { daysLeft, describePlan } from '../../config/planos';

/**
 * Aviso no topo do painel: sem plano ativo (pedidos pausados) ou teste grátis
 * nos últimos 3 dias. Fora disso não aparece.
 */
export function PlanBanner({ access }: { access: AccessSummary }) {
  if (!access.enforced) return null;
  const ending = access.planStatus === 'trial' && access.trialEndsAt && daysLeft(access.trialEndsAt) <= 3;
  if (access.plan && !ending) return null;
  const { title, detail, tone } = describePlan(access);
  return (
    <div className={`plan-banner is-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      <Link to="/planos">{access.plan ? 'Escolher plano' : 'Ver planos'}</Link>
    </div>
  );
}
