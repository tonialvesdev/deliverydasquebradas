import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import { api } from '../services/api/client';
import type { AccessSummary, SubscriptionPlanId } from '../types';

type Plan = { id: SubscriptionPlanId; name: string; price: number; interval: string; includes: string[]; note: string };
const statusLabel: Record<string, string> = { none: 'Não contratado', pending: 'Aguardando confirmação', active: 'Ativo', past_due: 'Pagamento pendente', cancelled: 'Cancelado', expired: 'Expirado' };

export function Plans() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [access, setAccess] = useState<AccessSummary | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => { api.access().then(({ plans: result, access: summary }) => { setPlans(result); setAccess(summary); }).catch(() => setNotice('Não foi possível carregar seus planos agora.')); }, []);
  const requestCrmAi = async () => {
    try { setNotice((await api.registerCrmAiInterest()).message); } catch (error) { setNotice(error instanceof Error ? error.message : 'Não foi possível registrar seu interesse.'); }
  };
  return <main className="plans"><Logo /><div className="plans-content"><p className="eyebrow">PLANOS E ACESSOS</p><h1>Escolha o apoio certo para seu delivery.</h1><p>O CRM AI PRO é opcional e pode ser contratado com ou sem a gestão de tráfego pago.</p>{access && <p className="plan-status">Tráfego: <b>{statusLabel[access.trafficStatus]}</b> · CRM AI PRO: <b>{statusLabel[access.crmAiStatus]}</b></p>}{notice && <p className="notice" role="status">{notice}</p>}<div className="plan-grid">{plans.map((plan) => <article className="plan-card" key={plan.id}><p className="eyebrow">{plan.id === 'crm_ai' ? 'ASSINATURA OPCIONAL' : 'SERVIÇO MENSAL'}</p><h2>{plan.name}</h2><strong>R$ {plan.price.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}<small>/{plan.interval}</small></strong><ul>{plan.includes.map((item) => <li key={item}>{item}</li>)}</ul><p>{plan.note}</p>{plan.id === 'crm_ai' ? <button className="button" onClick={requestCrmAi}>Conhecer o CRM AI PRO</button> : <span className="plan-contact">Contratação gerenciada pela equipe comercial.</span>}</article>)}</div>{access && <section className="agent-access-list"><h2>Suas IAs</h2>{access.agents.map((agent) => <div key={agent.id}><span>{agent.name}</span><b>{agent.available ? agent.access === 'advanced' ? 'Acesso ampliado' : agent.access === 'free' ? 'Grátis' : 'Acesso básico' : agent.upgradeMessage}</b>{agent.limit !== null && <small>{agent.remaining} de {agent.limit} usos restantes neste período</small>}</div>)}</section>}<Link className="button secondary" to="/dashboard">Voltar ao painel</Link></div></main>;
}
