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
import { whatsappNumber } from '../../src/utils/crm';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { activeStatus, currentPeriod, latestPlan, softwarePlan, type AgentUsage } from './access';
import type { PlanCardSubscription } from './planosCartao';
import type { PlanCharge } from './planosPix';

/**
 * Painel "Assinaturas" do administrador: quantas contas estão com plano pago, em teste, ativadas à mão ou
 * inativas, quantas assinaturas de cada plano, a receita do mês (o que entrou pelo Pix e pelo cartão dos planos) e
 * o resultado do mês (receita menos o custo de IA e os custos fixos, como o servidor). Funções puras, testadas
 * sem banco.
 *
 * Só conta compra feita no sistema: um plano ligado à mão no painel (cortesia, teste) aparece como "ativada à
 * mão" e não entra na receita, nos gráficos nem no lucro.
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

/** active: plano pago pelo sistema; manual: plano ativo ligado à mão no painel, sem pagamento pelo sistema. */
export type Situation = 'active' | 'manual' | 'trial' | 'inactive';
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
  /** WhatsApp do responsável (ou da loja), só dígitos com 55: para o botão "Chamar no WhatsApp". */
  phone?: string;
  /** Último pedido da loja (cardápio, PDV ou WhatsApp). */
  lastOrderAt?: string;
  /** Implantação: o que a loja já configurou para vender. */
  setup: { menu: boolean; whatsapp: boolean; delivery: boolean; firstOrder: boolean };
  /** Quanto a conta já pagou pelo sistema, desde sempre (Pix e cartão). */
  paidTotalBrl: number;
  /** Primeiro pagamento pelo sistema: há quanto tempo é cliente pagante. */
  firstPaidAt?: string;
}

/** O que cada loja já configurou (cardápio com produto, WhatsApp conectado, área de entrega). */
export type StoreSetup = Record<string, { menu: boolean; whatsapp: boolean; delivery: boolean }>;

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

/** Pagamento de plano recebido pelo sistema (Pix ou cartão no Mercado Pago do Delivery das Quebradas). */
export interface ReceivedPayment {
  id: string;
  userId: string;
  /** external: lançado à mão no painel (tráfego pago, dinheiro, transferência). */
  method: 'pix' | 'card' | 'external';
  paidAt: string;
  totalBrl: number;
  /** Quanto foi para cada categoria: o Essencial com o Pixel no mesmo pagamento divide em duas. */
  parts: { id: CategoryId; brl: number }[];
  /** Até quando o plano ficou pago com este pagamento. */
  periodEndsAt?: string;
}

function partsOf(planId: CategoryId, withPixel: boolean | undefined, totalBrl: number) {
  if (!withPixel || planId === 'meta_pixel') return [{ id: planId, brl: money(totalBrl) }];
  const pixel = Math.min(totalBrl, PIXEL_ADDON.price);
  return [
    { id: planId, brl: money(totalBrl - pixel) },
    { id: 'meta_pixel' as const, brl: money(pixel) }
  ];
}

/** Todos os pagamentos de planos que entraram: Pix pagos e cobranças do cartão aprovadas. */
export function receivedPayments(charges: PlanCharge[], cards: PlanCardSubscription[]): ReceivedPayment[] {
  const pix = charges
    .filter((charge) => charge.status === 'paid')
    .map((charge): ReceivedPayment => {
      const totalBrl = money(charge.amountCents / 100);
      return {
        id: `pix:${charge.id}`,
        userId: charge.userId,
        method: 'pix',
        paidAt: charge.paidAt ?? charge.updatedAt,
        totalBrl,
        parts: partsOf(charge.planId, charge.withPixel, totalBrl),
        periodEndsAt: charge.periodEndsAt
      };
    });
  const card = cards.flatMap((item) => {
    const logged = item.received ?? [];
    // Cobranças aprovadas antes de o valor e a data passarem a ser guardados: vale o valor do plano no último pagamento.
    const older = item.appliedPayments
      .filter((id) => !logged.some((entry) => entry.id === id))
      .map((id) => ({ id, amountCents: item.amountCents, paidAt: item.lastPaymentAt ?? item.updatedAt }));
    return [...logged, ...older].map((entry): ReceivedPayment => {
      const totalBrl = money(entry.amountCents / 100);
      return {
        id: `card:${item.id}:${entry.id}`,
        userId: item.userId,
        method: 'card',
        paidAt: entry.paidAt,
        totalBrl,
        parts: partsOf(item.planId, item.withPixel, totalBrl),
        periodEndsAt: item.periodEndsAt
      };
    });
  });
  return [...pix, ...card];
}

/** Recebimento fora do sistema, lançado pelo administrador (tráfego pago, dinheiro, transferência). */
export interface ExternalIncome {
  id: string;
  /** Dia do recebimento (AAAA-MM-DD, Brasília). */
  receivedOn: string;
  description: string;
  category: CategoryId;
  amountBrl: number;
  createdAt: string;
}

/** Recebimentos de fora entram na receita do mês em que chegaram; não mudam a situação de nenhuma conta. */
export const externalPayments = (items: ExternalIncome[]): ReceivedPayment[] =>
  items.map((item) => ({
    id: `fora:${item.id}`,
    userId: '',
    method: 'external',
    // Meio-dia em Brasília: o dia não muda com o fuso.
    paidAt: `${item.receivedOn}T15:00:00.000Z`,
    totalBrl: money(item.amountBrl),
    parts: [{ id: item.category, brl: money(item.amountBrl) }]
  }));

/** Confere o recebimento enviado pelo painel. Devolve null quando algo está fora do formato. */
export function parseExternalIncome(raw: unknown, newId: () => string, now = new Date()): ExternalIncome | null {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 80) : '';
  const amount = Number(input.amountBrl);
  const day = typeof input.receivedOn === 'string' ? input.receivedOn : '';
  const category = CATEGORIES.includes(input.category as CategoryId) ? (input.category as CategoryId) : null;
  if (!description || !category || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`))) return null;
  // Nada no futuro: é dinheiro que já entrou.
  if (day > saoPauloDay(now)) return null;
  return {
    id: newId(),
    receivedOn: day,
    description,
    category,
    amountBrl: money(amount),
    createdAt: now.toISOString()
  };
}

/** Pagamentos que entraram num mês de Brasília (AAAA-MM). */
export const paymentsOfMonth = (payments: ReceivedPayment[], month: string) =>
  payments.filter((payment) => saoPauloDay(payment.paidAt).slice(0, 7) === month);

/** Receita de um mês: o total e quanto veio de cada categoria. */
export function revenueOfMonth(payments: ReceivedPayment[], month: string) {
  const byCategory = new Map<CategoryId, number>();
  let total = 0;
  for (const payment of paymentsOfMonth(payments, month)) {
    total += payment.totalBrl;
    for (const part of payment.parts) byCategory.set(part.id, (byCategory.get(part.id) ?? 0) + part.brl);
  }
  return { totalBrl: money(total), byCategory };
}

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
  {
    now = new Date(),
    ignoreEmails = [] as string[],
    payments = [] as ReceivedPayment[],
    lastOrders = {} as Record<string, string>,
    setup = {} as StoreSetup
  }: {
    now?: Date;
    ignoreEmails?: string[];
    payments?: ReceivedPayment[];
    lastOrders?: Record<string, string>;
    setup?: StoreSetup;
  } = {}
) {
  const ignore = new Set(ignoreEmails.map((email) => email.trim().toLowerCase()));
  const owners = users.filter(
    (user) => !user.staffRole && !user.teamRole && user.role !== 'admin' && !ignore.has(user.email.toLowerCase())
  );
  const byUser = new Map<string, Subscription[]>();
  for (const item of subscriptions) byUser.set(item.userId, [...(byUser.get(item.userId) ?? []), item]);
  // Quanto cada conta já pagou e quando pagou a primeira vez (valor por cliente).
  const paidByUser = new Map<string, { total: number; first: string }>();
  for (const payment of payments) {
    if (!payment.userId) continue;
    const current = paidByUser.get(payment.userId);
    paidByUser.set(payment.userId, {
      total: (current?.total ?? 0) + payment.totalBrl,
      first: current && current.first < payment.paidAt ? current.first : payment.paidAt
    });
  }
  // Quem tem um pagamento pelo sistema que ainda cobre o dia de hoje.
  const paidUsers = new Set(
    payments
      .filter((payment) => payment.periodEndsAt && Date.parse(payment.periodEndsAt) >= now.getTime())
      .map((payment) => payment.userId)
  );

  const accounts = owners.map((user): SubscriptionAccount => {
    const own = byUser.get(user.id) ?? [];
    const business = businesses.find((item) => item.userId === user.id);
    const software = softwarePlan(own, user, now.getTime());
    const situation: Situation =
      software.status === 'active'
        ? paidUsers.has(user.id)
          ? 'active'
          : 'manual'
        : software.status === 'trial'
          ? 'trial'
          : 'inactive';
    const last = newest(own.filter(isSoftware));
    const pixel = activeStatus(latestPlan(own, 'meta_pixel'));
    const traffic = activeStatus(latestPlan(own, 'traffic_management'));
    const planId =
      situation === 'active' || situation === 'manual'
        ? software.plan
        : situation === 'inactive'
          ? ((last?.planId as SoftwarePlanId) ?? null)
          : null;
    const current = situation === 'active' || situation === 'manual' ? software.subscription : undefined;
    // Valor por mês só de quem paga pelo sistema: a conta ativada à mão não paga nada por ele.
    const monthlyBrl =
      situation === 'active'
        ? money(
            (planId ? categoryPrice(planId) : 0) + (pixel ? PIXEL_ADDON.price : 0) + (traffic ? TRAFFIC_PLAN.price : 0)
          )
        : 0;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      businessName: business?.name ?? '',
      phone: whatsappNumber(business?.ownerWhatsapp || business?.whatsapp || '') || undefined,
      lastOrderAt: business ? lastOrders[business.id] : undefined,
      setup: {
        menu: Boolean(business && setup[business.id]?.menu),
        whatsapp: Boolean(business && setup[business.id]?.whatsapp),
        delivery: Boolean(business && setup[business.id]?.delivery),
        firstOrder: Boolean(business && lastOrders[business.id])
      },
      paidTotalBrl: money(paidByUser.get(user.id)?.total ?? 0),
      firstPaidAt: paidByUser.get(user.id)?.first,
      createdAt: user.createdAt,
      situation,
      ...(situation === 'inactive'
        ? { reason: (software.status === 'none' ? 'trial_ended' : software.status) as InactiveReason }
        : {}),
      planId,
      endsAt:
        situation === 'active' || situation === 'manual'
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

  const month = revenueOfMonth(payments, currentPeriod(now).key.slice(0, 7));
  const categories = CATEGORIES.map((id): CategorySummary => {
    const active = accounts.filter(
      (account) =>
        account.situation === 'active' &&
        (id === 'meta_pixel' ? account.pixel : id === 'traffic_management' ? account.traffic : account.planId === id)
    ).length;
    const ever = owners.filter((user) =>
      (byUser.get(user.id) ?? []).some((item) => item.planId === id && item.status !== 'pending')
    ).length;
    const price = categoryPrice(id);
    return {
      id,
      name: PLAN_NAMES[id],
      price,
      active,
      ever: Math.max(ever, active),
      revenueBrl: money(month.byCategory.get(id) ?? 0)
    };
  });

  const counts = {
    active: accounts.filter((account) => account.situation === 'active').length,
    manual: accounts.filter((account) => account.situation === 'manual').length,
    trial: accounts.filter((account) => account.situation === 'trial').length,
    inactive: accounts.filter((account) => account.situation === 'inactive').length
  };
  return {
    accounts,
    categories,
    counts,
    funnel: [previousMonth(now), currentPeriod(now).key.slice(0, 7)].map((month) =>
      funnelOf(month, owners, payments, now)
    ),
    /** O que entrou no mês pelo sistema (Pix e cartão dos planos). */
    revenueBrl: month.totalBrl
  };
}

const previousMonth = (now: Date) => {
  const [year, month] = currentPeriod(now).key.slice(0, 7).split('-').map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
};

/**
 * Conversão de um mês: contas novas, testes que acabaram (e quantos já pagaram), primeiros pagamentos e contas
 * perdidas (o último período pago acabou no mês e ninguém pagou de novo).
 */
export function funnelOf(month: string, owners: User[], payments: ReceivedPayment[], now = new Date()) {
  const ofMonth = (iso: string) => saoPauloDay(iso).slice(0, 7) === month;
  const byUser = new Map<string, ReceivedPayment[]>();
  for (const payment of payments)
    if (payment.userId) byUser.set(payment.userId, [...(byUser.get(payment.userId) ?? []), payment]);
  const trialEnd = (user: User) => new Date(Date.parse(user.createdAt) + TRIAL_DAYS * DAY).toISOString();
  const trialsEnded = owners.filter((user) => ofMonth(trialEnd(user)) && Date.parse(trialEnd(user)) <= now.getTime());
  const firstPayment = (userId: string) =>
    (byUser.get(userId) ?? []).map((payment) => payment.paidAt).sort()[0] as string | undefined;
  const lastEnd = (userId: string) =>
    (byUser.get(userId) ?? [])
      .map((payment) => payment.periodEndsAt ?? '')
      .sort()
      .at(-1);
  return {
    month,
    newAccounts: owners.filter((user) => ofMonth(user.createdAt)).length,
    trialsEnded: trialsEnded.length,
    trialsConverted: trialsEnded.filter((user) => byUser.has(user.id)).length,
    firstPayments: owners.filter((user) => {
      const first = firstPayment(user.id);
      return first !== undefined && ofMonth(first);
    }).length,
    lost: owners.filter((user) => {
      const end = lastEnd(user.id);
      return Boolean(end) && ofMonth(end!) && Date.parse(end!) < now.getTime();
    }).length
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
