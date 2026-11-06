import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { Subscription, SubscriptionPlanId, User } from '../../src/types';
import { PLAN_CATALOG, SOFTWARE_PLANS, type SoftwarePlanId } from '../../src/config/planos';
import { mutateCollection, readCollectionBy } from '../database/repository';

/**
 * Cobrança automática dos planos pelo Asaas (assinatura mensal: Pix, boleto ou cartão).
 *
 * Variáveis de ambiente:
 * - ASAAS_API_KEY: chave da API (Configurações da conta → Integrações).
 * - ASAAS_AMBIENTE: "producao" ou "sandbox" (padrão: sandbox, para testar sem cobrar).
 * - ASAAS_WEBHOOK_TOKEN: token escolhido ao cadastrar o webhook no Asaas; os avisos
 *   sem esse token são recusados.
 * Sem ASAAS_API_KEY a cobrança continua manual (pedido de contratação + /admin).
 */

export const billingEnabled = () => Boolean(process.env.ASAAS_API_KEY?.trim());

const apiUrl = () =>
  process.env.ASAAS_API_URL?.trim() ||
  (process.env.ASAAS_AMBIENTE?.trim().toLowerCase() === 'producao'
    ? 'https://api.asaas.com/v3'
    : 'https://api-sandbox.asaas.com/v3');

/** Dias de tolerância depois do vencimento antes de o plano parar (o pagamento pode compensar com atraso). */
const GRACE_DAYS = 3;
const DAY = 86_400_000;

export class BillingError extends Error {}

async function asaas<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`${apiUrl()}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      access_token: process.env.ASAAS_API_KEY!.trim(),
      'User-Agent': 'MaisPedidos'
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
  const data = (await response.json().catch(() => null)) as (T & { errors?: { description?: string }[] }) | null;
  if (!response.ok)
    throw new BillingError(data?.errors?.[0]?.description || `O Asaas recusou a operação (${response.status}).`);
  return data as T;
}

/* ---------- CPF e CNPJ ---------- */

const onlyDigits = (value: string) => value.replace(/\D/g, '');

function validCpf(cpf: string) {
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i);
    const digit = ((sum * 10) % 11) % 10;
    if (digit !== Number(cpf[size])) return false;
  }
  return true;
}

function validCnpj(cnpj: string) {
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;
  const calc = (size: number) => {
    const weights = size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, i) => total + Number(cnpj[i]) * weight, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

/** CPF ou CNPJ só com dígitos, ou '' se for inválido. */
export function cleanDocument(value: unknown) {
  const digits = onlyDigits(typeof value === 'string' ? value : '');
  return validCpf(digits) || validCnpj(digits) ? digits : '';
}

/* ---------- regras da assinatura ---------- */

export type AsaasPayment = {
  id: string;
  subscription?: string;
  status?: string;
  dueDate?: string;
  value?: number;
  invoiceUrl?: string;
};

const addMonth = (iso: string) => {
  const date = new Date(`${iso}T12:00:00Z`);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 1);
  if (date.getUTCDate() !== day) date.setUTCDate(0); // 31/01 + 1 mês = 28 ou 29/02
  return date;
};

/**
 * O que um aviso de pagamento do Asaas faz com a assinatura. Pago: ativa até o
 * vencimento da próxima mensalidade (com tolerância). Vencido: "em atraso".
 * Assinatura excluída no Asaas: cancelada. Outros avisos não mudam nada.
 */
export function applyPaymentEvent(
  subscription: Subscription,
  event: string,
  payment: AsaasPayment | undefined,
  now = new Date()
): Subscription | null {
  const at = now.toISOString();
  if (
    (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') &&
    payment?.dueDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(payment.dueDate)
  ) {
    const paidUntil = new Date(addMonth(payment.dueDate).getTime() + GRACE_DAYS * DAY);
    const current = subscription.currentPeriodEndsAt ? Date.parse(subscription.currentPeriodEndsAt) : 0;
    // Aviso repetido ou de mensalidade antiga não encurta o período já pago.
    const endsAt = new Date(Math.max(current, paidUntil.getTime())).toISOString();
    return {
      ...subscription,
      status: 'active',
      startedAt: subscription.startedAt ?? at,
      currentPeriodEndsAt: endsAt,
      updatedAt: at
    };
  }
  if (event === 'PAYMENT_OVERDUE' && subscription.status !== 'cancelled')
    return { ...subscription, status: 'past_due', updatedAt: at };
  if (event === 'SUBSCRIPTION_DELETED' || event === 'SUBSCRIPTION_INACTIVATED') {
    // A própria loja cancelou a renovação: o aviso do Asaas chega na hora, mas o período já pago continua valendo.
    const paidUntil = subscription.currentPeriodEndsAt ? Date.parse(subscription.currentPeriodEndsAt) : 0;
    if (subscription.renewalCancelled && subscription.status === 'active' && paidUntil > now.getTime()) return null;
    return { ...subscription, status: 'cancelled', cancelledAt: at, updatedAt: at };
  }
  return null;
}

/** Confere o token do aviso (comparação em tempo constante). */
export function validWebhookToken(received: string | undefined) {
  const expected = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
  if (!expected || !received) return false;
  const a = Buffer.from(received),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ---------- operações ---------- */

type BillingCustomer = { id: string; userId: string; asaasCustomerId: string; document: string; createdAt: string };

const today = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10); // dia em Brasília

/** Cria a assinatura no Asaas e devolve o link da primeira cobrança para o cliente pagar. */
export async function startCheckout(user: User, planId: SoftwarePlanId, document: string) {
  const plan = PLAN_CATALOG.find((item) => item.id === planId);
  if (!plan) throw new BillingError('Plano inválido.');
  const [saved] = await readCollectionBy<BillingCustomer>('billing-customers', 'userId', user.id);
  let customerId = saved?.asaasCustomerId;
  if (!customerId || saved.document !== document) {
    const customer = await asaas<{ id: string }>('/customers', {
      method: 'POST',
      body: { name: user.name, email: user.email, cpfCnpj: document, externalReference: user.id }
    });
    customerId = customer.id;
    await mutateCollection<BillingCustomer, undefined>('billing-customers', (items) => ({
      items: [
        ...items.filter((item) => item.userId !== user.id),
        { id: user.id, userId: user.id, asaasCustomerId: customer.id, document, createdAt: new Date().toISOString() }
      ],
      result: undefined
    }));
  }
  const created = await asaas<{ id: string }>('/subscriptions', {
    method: 'POST',
    body: {
      customer: customerId,
      billingType: 'UNDEFINED',
      value: plan.price,
      nextDueDate: today(),
      cycle: 'MONTHLY',
      description: `MaisPedidos · plano ${plan.name}`,
      externalReference: `${user.id}:${planId}`
    }
  });
  const payments = await asaas<{ data: AsaasPayment[] }>(`/subscriptions/${created.id}/payments`);
  const invoiceUrl = payments.data?.[0]?.invoiceUrl;
  const now = new Date().toISOString();
  // Fica "aguardando pagamento" até o aviso do Asaas; outra tentativa pendente do mesmo plano é substituída.
  await mutateCollection<Subscription, undefined>('subscriptions', (items) => ({
    items: [
      ...items.filter((item) => !(item.userId === user.id && item.planId === planId && item.status === 'pending')),
      {
        id: randomUUID(),
        userId: user.id,
        planId,
        status: 'pending',
        externalReference: created.id,
        createdAt: now,
        updatedAt: now
      }
    ],
    result: undefined
  }));
  if (!invoiceUrl)
    throw new BillingError(
      'A assinatura foi criada, mas o Asaas não devolveu o link de pagamento. Confira no painel do Asaas.'
    );
  return { invoiceUrl, asaasSubscriptionId: created.id };
}

/** Aplica um aviso do Asaas. Ao ativar um plano do sistema, os outros planos do sistema são encerrados (lá e aqui). */
export async function handleWebhook(body: { event?: string; payment?: AsaasPayment; subscription?: { id?: string } }) {
  const event = String(body?.event ?? '');
  const externalId = body?.payment?.subscription ?? body?.subscription?.id;
  if (!event || !externalId) return { handled: false };
  let activated: Subscription | null = null;
  const replaced: string[] = [];
  await mutateCollection<Subscription, undefined>('subscriptions', (items) => {
    const index = items.findIndex((item) => item.externalReference === externalId);
    if (index < 0) return null;
    const updated = applyPaymentEvent(items[index], event, body.payment);
    if (!updated) return null;
    let next = [...items];
    next[index] = updated;
    if (
      updated.status === 'active' &&
      items[index].status !== 'active' &&
      SOFTWARE_PLANS.includes(updated.planId as SoftwarePlanId)
    ) {
      activated = updated;
      next = next.map((item) => {
        if (
          item.id === updated.id ||
          item.userId !== updated.userId ||
          item.status !== 'active' ||
          !SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId)
        )
          return item;
        if (item.externalReference) replaced.push(item.externalReference);
        return { ...item, status: 'cancelled' as const, cancelledAt: updated.updatedAt, updatedAt: updated.updatedAt };
      });
    }
    return { items: next, result: undefined };
  });
  // Troca de plano: a assinatura antiga para de cobrar no Asaas.
  for (const id of replaced) await asaas(`/subscriptions/${id}`, { method: 'DELETE' }).catch(() => undefined);
  return { handled: true, activated: Boolean(activated) };
}

/** Cancela a renovação: o plano continua valendo até o fim do período já pago. */
export async function cancelRenewal(user: User) {
  const subscriptions = await readCollectionBy<Subscription>('subscriptions', 'userId', user.id);
  const active = subscriptions.find(
    (item) =>
      item.status === 'active' && item.externalReference && SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId)
  );
  if (!active?.externalReference) throw new BillingError('Não há assinatura automática ativa para cancelar.');
  await asaas(`/subscriptions/${active.externalReference}`, { method: 'DELETE' });
  const at = new Date().toISOString();
  await mutateCollection<Subscription, undefined>('subscriptions', (items) => ({
    items: items.map((item) =>
      item.id === active.id ? { ...item, cancelledAt: at, renewalCancelled: true, updatedAt: at } : item
    ),
    result: undefined
  }));
  return { endsAt: active.currentPeriodEndsAt };
}

export const isSoftwarePlan = (planId: unknown): planId is SoftwarePlanId =>
  SOFTWARE_PLANS.includes(planId as SoftwarePlanId);
export type { SubscriptionPlanId };
