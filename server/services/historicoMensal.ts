import type { Business, Subscription, User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/repository';
import { currentPeriod, type AgentUsage } from './access';
import { usdToBrl } from './ai/custos';
import {
  aiCostOfMonth,
  monthElapsed,
  subscriptionsOverview,
  type CategoryId,
  type FixedCost
} from './assinaturasAdmin';
import { demoCredentials } from './demoAccount';
import { reportServerError } from './errorReports';

/**
 * Histórico mês a mês do painel "Assinaturas": receita, gastos (IA e custos fixos) e lucro de cada mês.
 *
 * O mês em andamento é calculado na hora, e o servidor guarda de hora em hora como ele está. Quando o mês vira
 * (meia-noite do dia 1º em Brasília), o mês que acabou é fechado: a receita e os custos fixos ficam como estavam
 * no fim dele, e a IA passa a ser o custo final do mês inteiro. Depois disso ele não muda mais, mesmo que os
 * preços, as assinaturas ou os custos fixos mudem.
 */

export const FIXED_COSTS = 'admin-fixed-costs';
export const MONTHLY_RESULTS = 'admin-monthly-results';

export interface MonthlyResult {
  /** AAAA-MM, o mês de Brasília. */
  id: string;
  month: string;
  /** Receita mensal pela tabela de preços (as assinaturas ativas). */
  revenueBrl: number;
  /** IA: no mês fechado, o custo final; no mês em andamento, o custo até agora. */
  aiCostBrl: number;
  /** IA do mês inteiro: a previsão no mês em andamento; no mês fechado, o custo final. */
  aiCostProjectedBrl: number;
  fixedCostsBrl: number;
  /** Receita menos a IA (a prevista, no mês em andamento) e os custos fixos. */
  profitBrl: number;
  accounts: { active: number; trial: number; inactive: number };
  categories: { id: CategoryId; active: number; revenueBrl: number }[];
  closed: boolean;
  updatedAt: string;
}

const money = (value: number) => Math.round(value * 100) / 100;
/** Quantos meses o painel mostra. */
const HISTORY_MONTHS = 24;

/** O mês agora: os números que o painel mostra e o que o histórico guarda. */
export async function liveMonth(now = new Date()) {
  const [users, subscriptions, businesses, usage, fixedCosts] = await Promise.all([
    readCollection<User>('users'),
    readCollection<Subscription>('subscriptions'),
    readCollection<Business>('businesses'),
    readCollection<AgentUsage>('agent-usage'),
    readCollection<FixedCost>(FIXED_COSTS)
  ]);
  const demo = demoCredentials()?.email;
  const overview = subscriptionsOverview(users, subscriptions, businesses, { now, ignoreEmails: demo ? [demo] : [] });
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
  return { overview, usage, usdBrl, fixedCosts, elapsed: monthElapsed(now), result };
}

/** Fecha um mês que já acabou: a IA vira o custo final do mês inteiro e o lucro é refeito com ele. */
export function closeMonth(
  record: MonthlyResult,
  usage: AgentUsage[],
  usdBrl: number,
  now = new Date()
): MonthlyResult {
  const ai = aiCostOfMonth(usage, `${record.month}-01T00:00:00.000Z`, usdBrl).soFarBrl;
  return {
    ...record,
    aiCostBrl: ai,
    aiCostProjectedBrl: ai,
    profitBrl: money(record.revenueBrl - ai - record.fixedCostsBrl),
    closed: true,
    updatedAt: now.toISOString()
  };
}

/** Meses guardados mais o mês em andamento, do mais antigo ao mais novo. Mês passado ainda aberto sai fechado. */
export function mergeHistory(saved: MonthlyResult[], current: MonthlyResult, usage: AgentUsage[], usdBrl: number) {
  const past = saved
    .filter((item) => item.month < current.month)
    .map((item) => (item.closed ? item : closeMonth(item, usage, usdBrl)));
  return [...past, current].sort((a, b) => a.month.localeCompare(b.month)).slice(-HISTORY_MONTHS);
}

/** Histórico para o painel, com o mês em andamento como está agora. */
export async function monthlyHistory(current: MonthlyResult, usage: AgentUsage[], usdBrl: number) {
  return mergeHistory(await readCollection<MonthlyResult>(MONTHLY_RESULTS), current, usage, usdBrl);
}

/** Guarda o mês em andamento como está agora e fecha os meses que já acabaram. */
export async function saveMonthlyResults(now = new Date()) {
  const { result, usage, usdBrl } = await liveMonth(now);
  await mutateCollection<MonthlyResult, undefined>(MONTHLY_RESULTS, (items) => ({
    items: [
      ...items
        .filter((item) => item.id !== result.id)
        .map((item) => (item.closed || item.month > result.month ? item : closeMonth(item, usage, usdBrl, now))),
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
