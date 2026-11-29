import type { Business, Subscription, User } from '../../src/types';
import {
  PIXEL_ADDON,
  PLAN_CATALOG,
  PLAN_NAMES,
  SOFTWARE_PLANS,
  TRAFFIC_PLAN,
  TRIAL_DAYS,
  type SoftwarePlanId
} from '../../src/config/planos';
import { activeStatus, currentPeriod, latestPlan, softwarePlan, type AgentUsage } from './access';

/**
 * Painel "Assinaturas" do administrador: quantas contas estão com plano ativo, em teste ou inativas, quantas
 * assinaturas de cada plano, a receita mensal (preço da tabela de cada plano ativo) e o resultado do mês
 * (receita menos o custo de IA e os custos fixos, como o servidor). Funções puras, testadas sem banco.
 */

/** Categorias do painel, na ordem fixa das cores: os três planos, o Pixel (adicional) e o tráfego (serviço). */
export type CategoryId = SoftwarePlanId | 'meta_pixel' | 'traffic_management';
export const CATEGORIES: CategoryId[] = [...SOFTWARE_PLANS, 'meta_pixel', 'traffic_management'];

export const categoryPrice = (id: CategoryId) =>
  id === 'meta_pixel'
    ? PIXEL_ADDON.price
    : id === 'traffic_management'
      ? TRAFFIC_PLAN.price
      : (PLAN_CATALOG.find((plan) => plan.id === id)?.price ?? 0);

export type Situation = 'active' | 'trial' | 'inactive';
/** Por que a conta está inativa: o teste acabou sem assinar, o plano venceu, foi cancelado... */
export type InactiveReason = 'trial_ended' | 'expired' | 'cancelled' | 'past_due' | 'pending';
/** Como o plano ativo é cobrado: cartão com renovação automática (ou cancelada) ou Pix/ativação manual. */
export type Billing = 'card' | 'card_cancelled' | 'manual';

export interface SubscriptionAccount {
  id: string;
  name: string;
  email: string;
  businessName: string;
  createdAt: string;
  situation: Situation;
  reason?: InactiveReason;
  /** Plano ativo; na conta inativa, o último plano que teve. */
  planId: SoftwarePlanId | null;
  /** Fim do período pago (ativa) ou quando venceu/cancelou (inativa). */
  endsAt?: string;
  trialEndsAt?: string;
  /** Pixel da Meta pago à parte (adicional do Essencial) ativo. */
  pixel: boolean;
  /** Gestão de tráfego ativa. */
  traffic: boolean;
  /** Quanto a conta paga por mês hoje (tabela de preços). */
  monthlyBrl: number;
  billing?: Billing;
}

export interface CategorySummary {
  id: CategoryId;
  name: string;
  price: number;
  /** Assinaturas ativas agora. */
  active: number;
  /** Contas que já assinaram em algum momento (contando as ativas). */
  ever: number;
  /** Receita mensal da categoria (ativas × preço). */
  revenueBrl: number;
}

const money = (value: number) => Math.round(value * 100) / 100;
const DAY = 86_400_000;
const CARD_REFERENCE = 'mp-cartao:';

const isSoftware = (item: Subscription) => SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId);
const newest = (items: Subscription[]) => [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

/**
 * Contas de clientes (donos de loja): sem funcionários da equipe interna, sem funcionários das lojas, sem os
 * administradores (que usam o sistema de graça) e sem a conta de demonstração.
 */
export function subscriptionsOverview(
  users: User[],
  subscriptions: Subscription[],
  businesses: Business[],
  { now = new Date(), ignoreEmails = [] as string[] } = {}
) {
  const ignore = new Set(ignoreEmails.map((email) => email.trim().toLowerCase()));
  const owners = users.filter(
    (user) => !user.staffRole && !user.teamRole && user.role !== 'admin' && !ignore.has(user.email.toLowerCase())
  );
  const byUser = new Map<string, Subscription[]>();
  for (const item of subscriptions) byUser.set(item.userId, [...(byUser.get(item.userId) ?? []), item]);

  const accounts = owners.map((user): SubscriptionAccount => {
    const own = byUser.get(user.id) ?? [];
    const software = softwarePlan(own, user, now.getTime());
    const situation: Situation =
      software.status === 'active' ? 'active' : software.status === 'trial' ? 'trial' : 'inactive';
    const last = newest(own.filter(isSoftware));
    const pixel = activeStatus(latestPlan(own, 'meta_pixel'));
    const traffic = activeStatus(latestPlan(own, 'traffic_management'));
    const planId =
      situation === 'active'
        ? software.plan
        : situation === 'inactive'
          ? ((last?.planId as SoftwarePlanId) ?? null)
          : null;
    const current = situation === 'active' ? software.subscription : undefined;
    const monthlyBrl = money(
      (situation === 'active' && planId ? categoryPrice(planId) : 0) +
        (pixel ? PIXEL_ADDON.price : 0) +
        (traffic ? TRAFFIC_PLAN.price : 0)
    );
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      businessName: businesses.find((item) => item.userId === user.id)?.name ?? '',
      createdAt: user.createdAt,
      situation,
      ...(situation === 'inactive'
        ? { reason: (software.status === 'none' ? 'trial_ended' : software.status) as InactiveReason }
        : {}),
      planId,
      endsAt:
        situation === 'active'
          ? current?.currentPeriodEndsAt
          : situation === 'inactive'
            ? (last?.currentPeriodEndsAt ?? last?.cancelledAt)
            : undefined,
      trialEndsAt:
        situation === 'trial' || (situation === 'inactive' && !last)
          ? new Date(Date.parse(user.createdAt) + TRIAL_DAYS * DAY).toISOString()
          : undefined,
      pixel,
      traffic,
      monthlyBrl,
      ...(current
        ? {
            billing: current.externalReference?.startsWith(CARD_REFERENCE)
              ? current.renewalCancelled
                ? ('card_cancelled' as const)
                : ('card' as const)
              : ('manual' as const)
          }
        : {})
    };
  });

  const categories = CATEGORIES.map((id): CategorySummary => {
    const active = accounts.filter((account) =>
      id === 'meta_pixel'
        ? account.pixel
        : id === 'traffic_management'
          ? account.traffic
          : account.situation === 'active' && account.planId === id
    ).length;
    const ever = owners.filter((user) =>
      (byUser.get(user.id) ?? []).some((item) => item.planId === id && item.status !== 'pending')
    ).length;
    const price = categoryPrice(id);
    return { id, name: PLAN_NAMES[id], price, active, ever: Math.max(ever, active), revenueBrl: money(active * price) };
  });

  const counts = {
    active: accounts.filter((account) => account.situation === 'active').length,
    trial: accounts.filter((account) => account.situation === 'trial').length,
    inactive: accounts.filter((account) => account.situation === 'inactive').length
  };
  return {
    accounts,
    categories,
    counts,
    revenueBrl: money(categories.reduce((sum, item) => sum + item.revenueBrl, 0))
  };
}

/** Quanto do mês (de Brasília, o mesmo período dos limites de IA) já passou: 0 a 1. */
export function monthElapsed(now = new Date()) {
  const period = currentPeriod(now);
  const start = Date.parse(period.start);
  const end = Date.parse(period.end);
  return Math.min(1, Math.max(0, (now.getTime() - start) / (end - start)));
}

/**
 * Custo de IA do mês em reais: até agora e a projeção para o mês inteiro (no ritmo de até hoje). Nos primeiros
 * dias o ritmo ainda oscila; por isso a projeção conta pelo menos um dia.
 */
export function aiCostOfMonth(usage: AgentUsage[], periodStart: string, usdBrl: number, now = new Date()) {
  const micros = usage
    .filter((item) => item.periodStart === periodStart)
    .reduce((sum, item) => sum + (item.costMicros ?? 0), 0);
  const soFar = money((micros / 1_000_000) * usdBrl);
  const period = currentPeriod(now);
  const daysInMonth = Math.round((Date.parse(period.end) - Date.parse(period.start)) / 86_400_000);
  const share = Math.max(monthElapsed(now), 1 / daysInMonth);
  return { soFarBrl: soFar, projectedBrl: money(soFar / share) };
}

/** Custos fixos do mês informados pelo administrador (servidor, domínio, ferramentas...). */
export interface FixedCost {
  id: string;
  name: string;
  monthlyBrl: number;
}

/** Confere a lista enviada pelo painel. Devolve null quando algo está fora do formato. */
export function parseFixedCosts(raw: unknown, newId: () => string): FixedCost[] | null {
  if (!Array.isArray(raw) || raw.length > 30) return null;
  const items: FixedCost[] = [];
  for (const entry of raw) {
    const input = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
    const value = Number(input.monthlyBrl);
    if (!name || !Number.isFinite(value) || value < 0 || value > 1_000_000) return null;
    const id = typeof input.id === 'string' && /^[\w-]{1,40}$/.test(input.id) ? input.id : newId();
    items.push({ id, name, monthlyBrl: money(value) });
  }
  return items;
}
