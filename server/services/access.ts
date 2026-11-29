import type { NextFunction, Response } from 'express';
import type {
  AccessSummary,
  AgentAccess,
  AgentId,
  Business,
  Subscription,
  SubscriptionPlanId,
  SubscriptionStatus,
  User
} from '../../src/types';
import {
  FEATURE_PLAN,
  PLAN_FEATURES,
  SOFTWARE_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN,
  type PlanFeature,
  type SoftwarePlanId
} from '../../src/config/planos';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { mutateCollection, readCollectionBy } from '../database/repository';
import type { AuthenticatedRequest } from '../middleware/requireAuth';
import { teamContext } from './team';

type AgentDefinition = Pick<AgentAccess, 'id' | 'name' | 'description'> & {
  traffic: boolean;
  crm: boolean;
  free?: boolean;
  future?: boolean;
};

const AGENTS: AgentDefinition[] = [
  {
    id: 'delivery_diagnostic',
    name: 'Diagnóstico do Delivery',
    description: 'Análise do momento e oportunidades de melhoria.',
    traffic: true,
    crm: true,
    free: true
  },
  {
    id: 'bia',
    name: 'Bia — Marketing',
    description: 'Legendas, CTAs, campanhas e planejamento.',
    traffic: true,
    crm: true,
    free: true
  },
  {
    id: 'leo',
    name: 'Leo — Vendas',
    description: 'Mensagens comerciais, conversão e follow-ups.',
    traffic: true,
    crm: true,
    free: true
  },
  {
    id: 'nina',
    name: 'Nina — Fidelização',
    description: 'Recompra e recuperação de clientes inativos.',
    traffic: false,
    crm: true
  },
  {
    id: 'max',
    name: 'Max — Tráfego',
    description: 'Métricas e recomendações de otimização.',
    traffic: false,
    crm: true
  },
  {
    id: 'lia',
    name: 'Lia — Criativos',
    description: 'Conceitos visuais, anúncios e roteiros.',
    traffic: false,
    crm: true
  },
  {
    id: 'dante',
    name: 'Dante — Gestor',
    description: 'Consolidação de resultados e estratégia.',
    traffic: false,
    crm: true
  },
  {
    id: 'bruno',
    name: 'Bruno — Financeiro',
    description: 'Receitas, despesas e rentabilidade.',
    traffic: false,
    crm: true
  }
];

type LimitTier = SoftwarePlanId | 'trial';

/**
 * Usos por mês de cada IA em cada plano (cada uso tem custo de IA). Plano fora da lista: a IA não está
 * incluída nele. O Diagnóstico não usa IA e fica sem limite em todos os planos.
 */
const AI_LIMITS: Partial<Record<AgentId, Partial<Record<LimitTier, number>>>> = {
  leo: { trial: 15, essential: 30, crm: 80, crm_ai: 150 },
  bia: { trial: 15, essential: 30, crm: 80, crm_ai: 150 },
  nina: { trial: 5, crm: 50, crm_ai: 100 },
  bruno: { crm: 30, crm_ai: 60 },
  lia: { trial: 5, crm: 15, crm_ai: 60 },
  max: { crm_ai: 40 },
  dante: { crm_ai: 40 }
};

/** Menor plano pago que inclui a IA, para a mensagem de quem ainda não tem. */
const firstPlanWith = (agentId: AgentId) => SOFTWARE_PLANS.find((plan) => AI_LIMITS[agentId]?.[plan] !== undefined);

export interface AgentUsage {
  id: string;
  userId: string;
  agentId: AgentId;
  periodStart: string;
  count: number;
  /** Custo estimado de IA no período, em micro-dólares (ver services/ai/custos.ts). */
  costMicros?: number;
  updatedAt: string;
}

export const activeStatus = (subscription: Subscription | undefined) => {
  if (!subscription || subscription.status !== 'active') return false;
  return !subscription.currentPeriodEndsAt || new Date(subscription.currentPeriodEndsAt).getTime() >= Date.now();
};

export const latestPlan = (subscriptions: Subscription[], planId: SubscriptionPlanId) =>
  subscriptions.filter((item) => item.planId === planId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

const effectiveStatus = (subscription: Subscription | undefined): SubscriptionStatus | 'none' => {
  if (!subscription) return 'none';
  if (
    subscription.status === 'active' &&
    subscription.currentPeriodEndsAt &&
    new Date(subscription.currentPeriodEndsAt).getTime() < Date.now()
  )
    return 'expired';
  return subscription.status;
};

/**
 * Mês de uso das IAs (limites e custo): o mês de Brasília, que vira à meia-noite do dia 1º. O servidor roda em
 * UTC; contado em UTC, o mês virava às 21h do último dia.
 * - key: rótulo do mês gravado no uso de cada agente (AAAA-MM-01T00:00:00.000Z, o mesmo formato de antes).
 * - start e end: o começo e o fim do mês de verdade (meia-noite do dia 1º em Brasília, escrita em UTC).
 */
export const currentPeriod = (date = new Date()) => {
  const [year, month] = saoPauloDay(date).split('-').map(Number);
  // Brasília fica em UTC−3 o ano todo (não há horário de verão desde 2019).
  const midnight = (monthIndex: number) => new Date(Date.UTC(year, monthIndex, 1, 3)).toISOString();
  return {
    key: new Date(Date.UTC(year, month - 1, 1)).toISOString(),
    start: midnight(month - 1),
    end: midnight(month)
  };
};

/**
 * Cobrança de planos ligada nesta instalação (COBRAR_PLANOS=1 no servidor hospedado).
 * Desligada (app desktop, launcher, desenvolvimento), a operação e o CRM ficam
 * liberados; os agentes de IA continuam dependendo da assinatura.
 */
export const plansEnforced = () => /^(1|true|sim)$/i.test(process.env.COBRAR_PLANOS ?? '');

const DAY = 86_400_000;

/** Plano do sistema em uso: o maior plano ativo, senão o teste grátis da conta nova. */
export function softwarePlan(subscriptions: Subscription[], user: Pick<User, 'createdAt' | 'role'>, now = Date.now()) {
  if (user.role === 'admin')
    return { plan: 'crm_ai' as SoftwarePlanId, status: 'active' as const, subscription: undefined };
  for (const id of [...SOFTWARE_PLANS].reverse()) {
    const subscription = latestPlan(subscriptions, id);
    if (activeStatus(subscription)) return { plan: id, status: 'active' as const, subscription };
  }
  const trialEndsAt = Date.parse(user.createdAt) + TRIAL_DAYS * DAY;
  if (now < trialEndsAt)
    return {
      plan: TRIAL_PLAN,
      status: 'trial' as const,
      trialEndsAt: new Date(trialEndsAt).toISOString(),
      subscription: undefined
    };
  const last = subscriptions
    .filter((item) => SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return { plan: null, status: effectiveStatus(last), subscription: undefined };
}

export async function getAccessSummary(user: User): Promise<AccessSummary> {
  // Funcionário usa o plano, o teste grátis e os limites de IA do dono do estabelecimento.
  const team = await teamContext(user);
  const owner = team.owner;
  const subscriptions = await readCollectionBy<Subscription>('subscriptions', 'userId', owner.id);
  const trafficSubscription = latestPlan(subscriptions, 'traffic_management');
  const software = softwarePlan(subscriptions, owner);
  const enforced = plansEnforced();
  const aiActive = software.status === 'active' && software.plan === 'crm_ai';
  const aiSubscription = latestPlan(subscriptions, 'crm_ai');
  const period = currentPeriod();
  const usage = (await readCollectionBy<AgentUsage>('agent-usage', 'userId', owner.id)).filter(
    (item) => item.periodStart === period.key
  );

  // Sem plano depois do teste: com a cobrança ligada, nenhuma IA; sem cobrança (app desktop), os usos do teste.
  const tier: LimitTier | null = software.status === 'trial' ? 'trial' : (software.plan ?? (enforced ? null : 'trial'));
  const agents = AGENTS.map((agent): AgentAccess => {
    const used = usage.find((item) => item.agentId === agent.id)?.count ?? 0;
    const unlimited = agent.id === 'delivery_diagnostic';
    const planLimit = tier ? AI_LIMITS[agent.id]?.[tier] : undefined;
    const available = unlimited || planLimit !== undefined;
    // No CRM AI, um limite combinado na assinatura vale no lugar do da tabela.
    const custom = aiActive ? aiSubscription?.limits?.[agent.id] : undefined;
    const limit = custom ?? (available && !unlimited ? planLimit! : null);
    const access = !available ? (agent.future ? 'future' : 'free') : aiActive && agent.crm ? 'advanced' : 'free';
    const upgradePlan = firstPlanWith(agent.id);
    return {
      id: agent.id,
      name: agent.name,
      description: agent.description,
      access,
      available,
      limit,
      used: limit === null ? 0 : used,
      remaining: limit === null ? null : Math.max(0, limit - used),
      upgradeMessage: available
        ? undefined
        : agent.future
          ? 'Disponível em planos futuros.'
          : upgradePlan === 'crm'
            ? 'Disponível a partir do plano CRM.'
            : 'Disponível no plano CRM AI.'
    };
  });

  const pixelSubscription = latestPlan(subscriptions, 'meta_pixel');
  const activePlans = [...SOFTWARE_PLANS, 'traffic_management' as const, 'meta_pixel' as const].filter((id) =>
    activeStatus(latestPlan(subscriptions, id))
  );
  return {
    currentPlans: activePlans,
    plan: software.plan,
    planStatus: software.status,
    trialEndsAt: software.trialEndsAt,
    planEndsAt: software.subscription?.currentPeriodEndsAt,
    planAutomatic: Boolean(software.subscription?.externalReference) || undefined,
    renewalCancelled: software.subscription?.renewalCancelled || undefined,
    pendingPlan: subscriptions
      .filter((item) => item.status === 'pending' && SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.planId as SoftwarePlanId | undefined,
    features: enforced
      ? planFeatures(software.plan, activeStatus(pixelSubscription))
      : aiActive
        ? PLAN_FEATURES.crm_ai
        : PLAN_FEATURES.crm,
    pixelAddon: pixelSubscription
      ? {
          active: activeStatus(pixelSubscription),
          endsAt: pixelSubscription.currentPeriodEndsAt
        }
      : undefined,
    enforced,
    trafficStatus: effectiveStatus(trafficSubscription),
    isAdmin: user.role === 'admin',
    periodStart: period.start,
    periodEnd: period.end,
    agents,
    teamRole: team.role,
    permissions: team.permissions
  };
}

/** Recursos do plano, mais o Pixel da Meta comprado à parte (adicional do Essencial). */
export function planFeatures(plan: SoftwarePlanId | null, pixelPaid: boolean): PlanFeature[] {
  if (!plan) return [];
  const features = PLAN_FEATURES[plan];
  return pixelPaid && !features.includes('pixel') ? [...features, 'pixel'] : features;
}

/** Recursos liberados para o dono do estabelecimento (rotas públicas do cardápio). */
export async function businessFeatures(businessId: string): Promise<PlanFeature[]> {
  if (!plansEnforced()) return PLAN_FEATURES.crm_ai;
  const [business] = await readCollectionBy<Business>('businesses', 'id', businessId);
  const [owner] = business ? await readCollectionBy<User>('users', 'id', business.userId) : [];
  if (!owner) return [];
  const subscriptions = await readCollectionBy<Subscription>('subscriptions', 'userId', owner.id);
  const software = softwarePlan(subscriptions, owner);
  return planFeatures(software.plan, activeStatus(latestPlan(subscriptions, 'meta_pixel')));
}

export const FEATURE_MESSAGES: Record<PlanFeature, string> = {
  operations:
    'Sua assinatura está inativa. Escolha um plano para voltar a receber pedidos; seus dados continuam guardados.',
  crm: 'Este recurso faz parte do plano CRM.',
  ai: 'Este recurso faz parte do plano CRM AI.',
  pixel: 'O Pixel da Meta vem nos planos CRM e CRM AI. No Essencial, é um adicional de R$ 30 por mês.'
};

/** Middleware: só segue se o plano da conta libera o recurso (responde 402 se não). */
export function requireFeature(feature: PlanFeature) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
      if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
      const summary = await getAccessSummary(user);
      if (summary.features.includes(feature)) return next();
      res
        .status(402)
        .json({ message: FEATURE_MESSAGES[feature], code: 'plan_required', feature, plan: FEATURE_PLAN[feature] });
    } catch (error) {
      next(error);
    }
  };
}

export async function authorizeAgent(user: User, agentId: AgentId) {
  const summary = await getAccessSummary(user);
  const agent = summary.agents.find((item) => item.id === agentId);
  if (!agent || !agent.available)
    return { allowed: false as const, status: 403, message: 'Esta IA não está incluída no seu plano atual.' };
  if (agent.remaining !== null && agent.remaining <= 0)
    return { allowed: false as const, status: 429, message: 'Você atingiu o limite de uso deste período.' };
  return { allowed: true as const, summary, agent };
}

/** Quantas vezes o agente já foi usado neste período (vale também para quem não tem limite no plano). */
export async function agentUsageCount(userId: string, agentId: AgentId) {
  const period = currentPeriod();
  return (
    (await readCollectionBy<AgentUsage>('agent-usage', 'userId', userId)).find(
      (item) => item.agentId === agentId && item.periodStart === period.key
    )?.count ?? 0
  );
}

export async function consumeAgentUsage(userId: string, agentId: AgentId, costMicros = 0) {
  const period = currentPeriod();
  await mutateCollection<AgentUsage, undefined>('agent-usage', (items) => {
    const index = items.findIndex(
      (item) => item.userId === userId && item.agentId === agentId && item.periodStart === period.key
    );
    const updatedAt = new Date().toISOString();
    if (index < 0)
      return {
        items: [
          ...items,
          {
            id: `${userId}:${agentId}:${period.key}`,
            userId,
            agentId,
            periodStart: period.key,
            count: 1,
            costMicros,
            updatedAt
          }
        ],
        result: undefined
      };
    const next = [...items];
    next[index] = {
      ...next[index],
      count: next[index].count + 1,
      costMicros: (next[index].costMicros ?? 0) + costMicros,
      updatedAt
    };
    return { items: next, result: undefined };
  });
}
