import type { AccessSummary, AgentAccess, AgentId, Subscription, SubscriptionPlanId, SubscriptionStatus, User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/jsonRepository';

type AgentDefinition = Pick<AgentAccess, 'id' | 'name' | 'description'> & { traffic: boolean; crm: boolean; free?: boolean; future?: boolean };

const AGENTS: AgentDefinition[] = [
  { id: 'delivery_diagnostic', name: 'Diagnóstico do Delivery', description: 'Análise do momento e oportunidades de melhoria.', traffic: true, crm: true, free: true },
  { id: 'bia', name: 'Bia — Marketing', description: 'Legendas, CTAs, campanhas e planejamento.', traffic: true, crm: true, free: true },
  { id: 'leo', name: 'Leo — Vendas', description: 'Mensagens comerciais, conversão e follow-ups.', traffic: true, crm: true, free: true },
  { id: 'nina', name: 'Nina — Fidelização', description: 'Recompra e recuperação de clientes inativos.', traffic: false, crm: true },
  { id: 'max', name: 'Max — Tráfego', description: 'Métricas e recomendações de otimização.', traffic: false, crm: true },
  { id: 'lia', name: 'Lia — Criativos', description: 'Conceitos visuais, anúncios e roteiros.', traffic: false, crm: true },
  { id: 'dante', name: 'Dante — Gestor', description: 'Consolidação de resultados e estratégia.', traffic: false, crm: true },
  { id: 'bruno', name: 'Bruno — Financeiro', description: 'Receitas, despesas e rentabilidade.', traffic: false, crm: true },
];

const CRM_LIMITS: Record<AgentId, number> = {
  delivery_diagnostic: 30, leo: 80, bia: 80, nina: 50, max: 50, lia: 40, dante: 40, bruno: 40,
};

export interface AgentUsage { id: string; userId: string; agentId: AgentId; periodStart: string; count: number; updatedAt: string; }

const activeStatus = (subscription: Subscription | undefined) => {
  if (!subscription || subscription.status !== 'active') return false;
  return !subscription.currentPeriodEndsAt || new Date(subscription.currentPeriodEndsAt).getTime() >= Date.now();
};

const latestPlan = (subscriptions: Subscription[], planId: SubscriptionPlanId) =>
  subscriptions.filter((item) => item.planId === planId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

const effectiveStatus = (subscription: Subscription | undefined): SubscriptionStatus | 'none' => {
  if (!subscription) return 'none';
  if (subscription.status === 'active' && subscription.currentPeriodEndsAt && new Date(subscription.currentPeriodEndsAt).getTime() < Date.now()) return 'expired';
  return subscription.status;
};

export const currentPeriod = (date = new Date()) => {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return { start: start.toISOString(), end: end.toISOString() };
};

export async function getAccessSummary(user: User): Promise<AccessSummary> {
  const subscriptions = (await readCollection<Subscription>('subscriptions')).filter((item) => item.userId === user.id);
  const trafficSubscription = latestPlan(subscriptions, 'traffic_management');
  const crmSubscription = latestPlan(subscriptions, 'crm_ai');
  const trafficActive = activeStatus(trafficSubscription);
  const crmActive = activeStatus(crmSubscription);
  const period = currentPeriod();
  const usage = (await readCollection<AgentUsage>('agent-usage')).filter((item) => item.userId === user.id && item.periodStart === period.start);

  const agents = AGENTS.map((agent): AgentAccess => {
    const used = usage.find((item) => item.agentId === agent.id)?.count ?? 0;
    const limit = crmActive && agent.crm ? (crmSubscription?.limits?.[agent.id] ?? CRM_LIMITS[agent.id]) : null;
    const access = crmActive && agent.crm ? 'advanced' : trafficActive && agent.traffic ? 'basic' : agent.free ? 'free' : agent.future ? 'future' : 'free';
    const available = access === 'free' ? Boolean(agent.free) : access === 'basic' || access === 'advanced';
    return {
      id: agent.id, name: agent.name, description: agent.description, access, available, limit,
      used: limit === null ? 0 : used, remaining: limit === null ? null : Math.max(limit - used),
      upgradeMessage: available ? undefined : agent.future ? 'Disponível em planos futuros.' : 'Disponível com o CRM AI PRO.',
    };
  });

  return {
    currentPlans: [trafficActive && 'traffic_management', crmActive && 'crm_ai'].filter(Boolean) as SubscriptionPlanId[],
    trafficStatus: effectiveStatus(trafficSubscription), crmAiStatus: effectiveStatus(crmSubscription),
    isAdmin: user.role === 'admin', periodStart: period.start, periodEnd: period.end, agents,
  };
}

export async function authorizeAgent(user: User, agentId: AgentId) {
  const summary = await getAccessSummary(user);
  const agent = summary.agents.find((item) => item.id === agentId);
  if (!agent || !agent.available) return { allowed: false as const, status: 403, message: 'Esta IA não está incluída no seu plano atual.' };
  if (agent.remaining !== null && agent.remaining <= 0) return { allowed: false as const, status: 429, message: 'Você atingiu o limite de uso deste período.' };
  return { allowed: true as const, summary, agent };
}

export async function consumeAgentUsage(userId: string, agentId: AgentId) {
  const period = currentPeriod();
  await mutateCollection<AgentUsage, undefined>('agent-usage', (items) => {
    const index = items.findIndex((item) => item.userId === userId && item.agentId === agentId && item.periodStart === period.start);
    const updatedAt = new Date().toISOString();
    if (index < 0) return { items: [...items, { id: `${userId}:${agentId}:${period.start}`, userId, agentId, periodStart: period.start, count: 1, updatedAt }], result: undefined };
    const next = [...items];
    next[index] = { ...next[index], count: next[index].count + 1, updatedAt };
    return { items: next, result: undefined };
  });
}

export const planDetails = [
  { id: 'traffic_management', name: 'Gestão de tráfego pago', price: 1500, interval: 'mês', includes: ['Diagnóstico do Delivery básico', 'Bia básica', 'Leo básico'], note: 'A verba de anúncios não está incluída.' },
  { id: 'crm_ai', name: 'CRM AI PRO', price: 99.99, interval: 'mês', includes: ['Diagnóstico aprofundado', 'Todos os 7 agentes de IA', 'Limites configuráveis por IA'], note: 'Contratação opcional e independente.' },
];
