import type { Business, MenuProduct, StorefrontDelivery, StorefrontOrder, Subscription, User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/repository';
import { currentPeriod, type AgentUsage } from './access';
import { usdToBrl } from './ai/custos';
import {
  aiCostOfMonth,
  externalPayments,
  monthElapsed,
  receivedPayments,
  revenueOfMonth,
  subscriptionsOverview,
  type CategoryId,
  type ExternalIncome,
  type FixedCost,
  type ReceivedPayment,
  type StoreSetup
} from './assinaturasAdmin';
import { demoCredentials } from './demoAccount';
import { reportServerError } from './errorReports';
import type { PlanCardSubscription } from './planosCartao';
import type { PlanCharge } from './planosPix';

/**
 * Histórico mês a mês do painel "Assinaturas": receita, gastos (IA e custos fixos) e lucro de cada mês.
 *
 * A receita é o que entrou pelo sistema no mês (Pix e cartão dos planos); plano ligado à mão não conta.
 * O mês em andamento é calculado na hora, e o servidor guarda de hora em hora como ele está. Quando o mês vira
 * (meia-noite do dia 1º em Brasília), o mês que acabou é fechado: a receita é refeita com todos os pagamentos dele,
 * os custos fixos ficam como estavam no fim do mês e a IA passa a ser o custo final. Depois disso ele não muda mais.
 */

export const FIXED_COSTS = 'admin-fixed-costs';
/** Recebimentos fora do sistema lançados pelo administrador (tráfego pago, dinheiro, transferência). */
export const EXTERNAL_INCOME = 'admin-external-income';
export const MONTHLY_RESULTS = 'admin-monthly-results';

export interface MonthlyResult {
  /** AAAA-MM, o mês de Brasília. */
  id: string;
  month: string;
  /** O que entrou no mês pelo sistema (Pix e cartão dos planos). */
  revenueBrl: number;
  /** IA: no mês fechado, o custo final; no mês em andamento, o custo até agora. */
  aiCostBrl: number;
  /** IA do mês inteiro: a previsão no mês em andamento; no mês fechado, o custo final. */
  aiCostProjectedBrl: number;
  fixedCostsBrl: number;
  /** Receita menos a IA (a prevista, no mês em andamento) e os custos fixos. */
  profitBrl: number;
  accounts: { active: number; manual?: number; trial: number; inactive: number };
  categories: { id: CategoryId; active: number; revenueBrl: number }[];
  closed: boolean;
  updatedAt: string;
}

const money = (value: number) => Math.round(value * 100) / 100;
/** Quantos meses o painel mostra. */
const HISTORY_MONTHS = 24;

/** De onde saem os números de um mês: o uso das IAs, os pagamentos recebidos e o dólar. */
export type MonthSources = { usage: AgentUsage[]; payments: ReceivedPayment[]; usdBrl: number };

/** O mês agora: os números que o painel mostra e o que o histórico guarda. */
export async function liveMonth(now = new Date()) {
  const [
    users,
    subscriptions,
    businesses,
    usage,
    fixedCosts,
    charges,
    cards,
    external,
    orders,
    products,
    deliveries,
    connections
  ] = await Promise.all([
    readCollection<User>('users'),
    readCollection<Subscription>('subscriptions'),
    readCollection<Business>('businesses'),
    readCollection<AgentUsage>('agent-usage'),
    readCollection<FixedCost>(FIXED_COSTS),
    readCollection<PlanCharge>('plan-charges'),
    readCollection<PlanCardSubscription>('plan-card-subscriptions'),
    readCollection<ExternalIncome>(EXTERNAL_INCOME),
    readCollection<StorefrontOrder>('storefront-orders'),
    readCollection<MenuProduct>('menu-products'),
    readCollection<StorefrontDelivery>('storefront-delivery'),
    readCollection<{ businessId: string }>('whatsapp-connections')
  ]);
  // Implantação de cada loja: cardápio com produto, WhatsApp conectado ao sistema e área de entrega ativa.
  const setup: StoreSetup = {};
  for (const business of businesses)
    setup[business.id] = {
      menu: products.some((item) => item.businessId === business.id),
      whatsapp: connections.some((item) => item.businessId === business.id),
      delivery: deliveries.some(
        (item) => item.businessId === business.id && (item.zones ?? []).some((zone) => zone.active !== false)
      )
    };
  const payments = [...receivedPayments(charges, cards), ...externalPayments(external)];
  // Último pedido de cada loja: mostra quem parou de vender (risco de cancelar).
  const lastOrders: Record<string, string> = {};
  for (const order of orders)
    if (!lastOrders[order.businessId] || order.createdAt > lastOrders[order.businessId])
      lastOrders[order.businessId] = order.createdAt;
  const demo = demoCredentials()?.email;
  const overview = subscriptionsOverview(users, subscriptions, businesses, {
    now,
    ignoreEmails: demo ? [demo] : [],
    payments,
    lastOrders,
    setup
  });
  const usdBrl = usdToBrl();
  const period = currentPeriod(now);
  const ai = aiCostOfMonth(usage, period.key, usdBrl, now);
  const fixedCostsBrl = money(fixedCosts.reduce((sum, item) => sum + item.monthlyBrl, 0));
  const month = period.key.slice(0, 7);
  const result: MonthlyResult = {
    id: month,
    month,
    revenueBrl: overview.revenueBrl,
    aiCostBrl: ai.soFarBrl,
    aiCostProjectedBrl: ai.projectedBrl,
    fixedCostsBrl,
    profitBrl: money(overview.revenueBrl - ai.projectedBrl - fixedCostsBrl),
    accounts: overview.counts,
    categories: overview.categories.map(({ id, active, revenueBrl }) => ({ id, active, revenueBrl })),
    closed: false,
    updatedAt: now.toISOString()
  };
  const externalIncome = [...external].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn)).slice(0, 60);
  return { overview, usage, payments, usdBrl, fixedCosts, externalIncome, elapsed: monthElapsed(now), result };
}

/**
 * Fecha um mês que já acabou: a receita é refeita com todos os pagamentos que entraram nele, a IA vira o custo
 * final do mês inteiro e o lucro é refeito com os dois.
 */
export function closeMonth(record: MonthlyResult, sources: MonthSources, now = new Date()): MonthlyResult {
  const ai = aiCostOfMonth(sources.usage, `${record.month}-01T00:00:00.000Z`, sources.usdBrl).soFarBrl;
  const revenue = revenueOfMonth(sources.payments, record.month);
  return {
    ...record,
    revenueBrl: revenue.totalBrl,
    categories: record.categories.map((item) => ({
      ...item,
      revenueBrl: money(revenue.byCategory.get(item.id) ?? 0)
    })),
    aiCostBrl: ai,
    aiCostProjectedBrl: ai,
    profitBrl: money(revenue.totalBrl - ai - record.fixedCostsBrl),
    closed: true,
    updatedAt: now.toISOString()
  };
}

/** Meses guardados mais o mês em andamento, do mais antigo ao mais novo. Mês passado ainda aberto sai fechado. */
export function mergeHistory(saved: MonthlyResult[], current: MonthlyResult, sources: MonthSources) {
  const past = saved
    .filter((item) => item.month < current.month)
    .map((item) => (item.closed ? item : closeMonth(item, sources)));
  return [...past, current].sort((a, b) => a.month.localeCompare(b.month)).slice(-HISTORY_MONTHS);
}

/** Histórico para o painel, com o mês em andamento como está agora. */
export async function monthlyHistory(current: MonthlyResult, sources: MonthSources) {
  return mergeHistory(await readCollection<MonthlyResult>(MONTHLY_RESULTS), current, sources);
}

/** Guarda o mês em andamento como está agora e fecha os meses que já acabaram. */
export async function saveMonthlyResults(now = new Date()) {
  const { result, usage, payments, usdBrl } = await liveMonth(now);
  const sources = { usage, payments, usdBrl };
  await mutateCollection<MonthlyResult, undefined>(MONTHLY_RESULTS, (items) => ({
    items: [
      ...items
        .filter((item) => item.id !== result.id)
        .map((item) => (item.closed || item.month > result.month ? item : closeMonth(item, sources, now))),
      result
    ],
    result: undefined
  }));
  return result;
}

const HOUR = 60 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | undefined;

/**
 * Ao ligar e de hora em hora: guarda o mês em andamento e, na virada, fecha o anterior. Só no servidor da nuvem
 * (o painel de administração é de lá; o app do computador da loja não precisa disso).
 */
export function startMonthlyResultsWorker() {
  if (timer || process.env.MAISPEDIDO_COMPUTADOR_LOCAL === '1') return false;
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return false;
  const run = () =>
    void saveMonthlyResults().catch((error) => reportServerError(error, 'histórico mensal das assinaturas'));
  run();
  timer = setInterval(run, HOUR);
  timer.unref();
  return true;
}
