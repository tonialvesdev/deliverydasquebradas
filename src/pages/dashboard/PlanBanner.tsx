import { Link } from 'react-router-dom';
import type { AccessSummary } from '../../types';
import { daysLeft, describePlan } from '../../config/planos';

/**
 * Aviso no topo do painel: sem plano ativo (pedidos pausados), teste grátis nos últimos
 * 3 dias ou plano pago mês a mês perto de vencer. Fora disso não aparece.
 */
export function PlanBanner({ access }: { access: AccessSummary }) {
  if (!access.enforced) return null;
  const situation = describePlan(access);
  const ending = access.planStatus === 'trial' && access.trialEndsAt && daysLeft(access.trialEndsAt) <= 3;
  const dueSoon = 'dueSoon' in situation && situation.dueSoon;
  if (access.plan && !ending && !dueSoon) return null;
  const { title, detail, tone } = situation;
  return (
    <div className={`plan-banner is-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      {dueSoon && access.plan ? (
        <Link to={`/planos?pagar=${access.plan}`}>Pagar agora</Link>
      ) : (
        <Link to="/planos">{access.plan ? 'Escolher plano' : 'Ver planos'}</Link>
      )}
    </div>
  );
}
