import { randomUUID } from 'node:crypto';
import type { Subscription, User } from '../../src/types';
import type { SoftwarePlanId } from '../../src/config/planos';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import {
  mpCancelPreapproval,
  mpCreatePreapproval,
  mpGetAuthorizedPayment,
  mpGetPreapproval,
  mpSearchAuthorizedPayments,
  type MpAuthorizedPayment
} from './payments/mercadoPago';
import { applyPlanPayment, chargeItem, PlanPixError } from './planosPix';
import { notifyPlanPayment } from './avisoPagamento';

/**
 * Plano pago no cartão de crédito, com cobrança automática todo mês na conta do Mercado Pago do
 * Delivery das Quebradas (assinatura "preapproval"). O lojista põe o cartão na página do Mercado Pago; cada
 * cobrança aprovada soma 1 mês ao plano (e ao Pixel, se foi junto). Só para quando ele cancela.
 *
 * Usa o mesmo MP_PLANOS_ACCESS_TOKEN do Pix dos planos. CARTAO_PLANOS=0 esconde a opção.
 */
export const planCardEnabled = () =>
  Boolean(process.env.MP_PLANOS_ACCESS_TOKEN?.trim()) && process.env.CARTAO_PLANOS?.trim() !== '0';
const token = () => process.env.MP_PLANOS_ACCESS_TOKEN!.trim();

const COLLECTION = 'plan-card-subscriptions';
/** Prefixo do externalReference das assinaturas do sistema pagas no cartão. */
export const CARD_REFERENCE = 'mp-cartao:';

export type PlanCardSubscription = {
  id: string;
  userId: string;
  planId: SoftwarePlanId;
  withPixel?: boolean;
  amountCents: number;
  payerEmail: string;
  mpPreapprovalId: string;
  initPoint: string;
  status: 'pending' | 'authorized' | 'paused' | 'cancelled';
  /** Cobranças do mês já somadas ao plano (não soma duas vezes com aviso repetido). */
  appliedPayments: string[];
  /** Cada cobrança aprovada, com o valor e a data: é a receita do painel de Assinaturas. */
  received?: { id: string; amountCents: number; paidAt: string }[];
  lastPaymentAt?: string;
  periodEndsAt?: string;
  createdAt: string;
  updatedAt: string;
};

export const publicCardSubscription = (item: PlanCardSubscription) => ({
  id: item.id,
  planId: item.planId,
  withPixel: item.withPixel,
  amountCents: item.amountCents,
  status: item.status,
  initPoint: item.status === 'pending' ? item.initPoint : undefined,
  periodEndsAt: item.periodEndsAt
});

const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

function appUrl() {
  const base = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '');
  return base?.startsWith('https://') ? base : undefined;
}

async function save(item: PlanCardSubscription) {
  await mutateCollection<PlanCardSubscription, undefined>(COLLECTION, (items) => ({
    items: [...items.filter((current) => current.id !== item.id), item],
    result: undefined
  }));
}

/**
 * Cria a assinatura no Mercado Pago e devolve o endereço da página do cartão. O e-mail tem de ser o da
 * conta Mercado Pago de quem vai pagar (o Mercado Pago confere).
 */
export async function createPlanCard(
  owner: User,
  planId: SoftwarePlanId,
  payerEmail: string,
  withPixel = false,
  now = new Date()
) {
  const email = payerEmail.trim().toLowerCase();
  if (!validEmail(email)) throw new PlanPixError('Informe o e-mail da sua conta do Mercado Pago.');
  const base = appUrl();
  if (!base) throw new PlanPixError('O endereço do sistema (PUBLIC_APP_URL) não está configurado no servidor.');
  const item = chargeItem(planId, withPixel);
  const id = randomUUID();
  const preapproval = await mpCreatePreapproval(token(), {
    amountCents: item.amountCents,
    reason: item.description.replace(' (1 mês)', ' (mensal)'),
    externalReference: `${CARD_REFERENCE}${id}`,
    payerEmail: email,
    backUrl: `${base}/planos?cartao=${id}`,
    notificationUrl: `${base}/api/billing/mercadopago/webhook?source_news=webhooks`
  });
  if (!preapproval.id || !preapproval.init_point)
    throw new PlanPixError('O Mercado Pago não devolveu a página do cartão. Tente de novo.');
  const at = now.toISOString();
  const created: PlanCardSubscription = {
    id,
    userId: owner.id,
    planId,
    ...(item.withPixel ? { withPixel: true } : {}),
    amountCents: item.amountCents,
    payerEmail: email,
    mpPreapprovalId: preapproval.id,
    initPoint: preapproval.init_point,
    status: 'pending',
    appliedPayments: [],
    createdAt: at,
    updatedAt: at
  };
  await save(created);
  return created;
}

const approved = (payment: MpAuthorizedPayment) =>
  payment.payment?.status === 'approved' || (payment.status === 'processed' && !payment.payment?.status);

/**
 * Soma 1 mês ao plano por cobrança aprovada (uma vez só por cobrança). As outras assinaturas no cartão do
 * lojista são canceladas no Mercado Pago (troca de plano não cobra duas vezes).
 */
async function applyPayments(card: PlanCardSubscription, payments: MpAuthorizedPayment[], now: Date) {
  const fresh = payments.filter((payment) => approved(payment) && !card.appliedPayments.includes(String(payment.id)));
  if (!fresh.length) return card;
  // Marca primeiro (com trava): dois avisos ao mesmo tempo não somam o mesmo mês duas vezes.
  const claimed = await mutateCollection<PlanCardSubscription, string[]>(COLLECTION, (items) => {
    const index = items.findIndex((item) => item.id === card.id);
    if (index < 0) return null;
    const ids = fresh.map((payment) => String(payment.id)).filter((id) => !items[index].appliedPayments.includes(id));
    if (!ids.length) return null;
    const next = [...items];
    next[index] = { ...items[index], appliedPayments: [...items[index].appliedPayments, ...ids] };
    return { items: next, result: ids };
  });
  if (!claimed?.length) return (await cardOf(card.userId, card.id)) ?? card;
  const reference = `${CARD_REFERENCE}${card.id}`;
  const endsAt = await mutateCollection<Subscription, string>('subscriptions', (items) => {
    let current = items;
    let end = '';
    for (let i = 0; i < claimed.length; i++) {
      const plan = applyPlanPayment(current, card.userId, card.planId, now);
      end = plan.endsAt;
      current = plan.items;
      if (card.withPixel) current = applyPlanPayment(current, card.userId, 'meta_pixel', now, end).items;
    }
    // Plano no cartão: a tela mostra "renova sozinho" e o botão de cancelar.
    current = current.map((item) =>
      item.userId === card.userId &&
      item.planId === card.planId &&
      item.status === 'active' &&
      item.currentPeriodEndsAt === end
        ? { ...item, externalReference: reference, renewalCancelled: undefined }
        : item
    );
    return { items: current, result: end };
  });
  const at = now.toISOString();
  const latest = (await cardOf(card.userId, card.id)) ?? card;
  const received = claimed.map((id) => {
    const payment = fresh.find((item) => String(item.id) === id);
    return {
      id,
      amountCents:
        typeof payment?.transaction_amount === 'number'
          ? Math.round(payment.transaction_amount * 100)
          : latest.amountCents,
      paidAt: payment?.debit_date ?? payment?.date_created ?? at
    };
  });
  // A primeira cobrança confirma a assinatura. Cobrança atrasada de uma assinatura já cancelada ou pausada soma o
  // mês pago, mas não a faz voltar a "cobrando" (a tela mostraria "renova sozinho" e o botão de cancelar).
  const stillCharging = latest.status === 'pending' || latest.status === 'authorized';
  const updated: PlanCardSubscription = {
    ...latest,
    received: [...(latest.received ?? []).filter((item) => !claimed.includes(item.id)), ...received],
    status: stillCharging ? 'authorized' : latest.status,
    lastPaymentAt: at,
    periodEndsAt: endsAt ?? undefined,
    updatedAt: at
  };
  await save(updated);
  if (!stillCharging) await markRenewal(updated, true);
  for (const payment of received)
    notifyPlanPayment({
      userId: card.userId,
      planId: card.planId,
      withPixel: card.withPixel,
      amountCents: payment.amountCents,
      method: 'cartão'
    });
  // Outra assinatura no cartão do mesmo lojista (plano antigo) para de cobrar. Só quando esta é a que está cobrando:
  // a cobrança atrasada de uma assinatura antiga não cancela a atual.
  if (!stillCharging) return updated;
  for (const other of (await readCollectionBy<PlanCardSubscription>(COLLECTION, 'userId', card.userId)).filter(
    (item) => item.id !== card.id && (item.status === 'authorized' || item.status === 'pending')
  )) {
    await mpCancelPreapproval(token(), other.mpPreapprovalId).catch(() => undefined);
    await save({ ...other, status: 'cancelled', updatedAt: at });
  }
  return updated;
}

/**
 * O Mercado Pago parou de cobrar (ou voltou): a tela de planos só mostra "renova sozinho" e o botão de cancelar
 * quando a renovação ainda vai acontecer.
 */
async function markRenewal(card: PlanCardSubscription, stopped: boolean) {
  const reference = `${CARD_REFERENCE}${card.id}`;
  await mutateCollection<Subscription, undefined>('subscriptions', (items) => {
    let changed = false;
    const next = items.map((item) => {
      if (item.externalReference !== reference || Boolean(item.renewalCancelled) === stopped) return item;
      changed = true;
      return { ...item, renewalCancelled: stopped ? true : undefined };
    });
    return changed ? { items: next, result: undefined } : null;
  });
}

/** Confere no Mercado Pago a situação da assinatura e as cobranças já feitas. */
export async function refreshPlanCard(card: PlanCardSubscription, now = new Date()) {
  const preapproval = await mpGetPreapproval(token(), card.mpPreapprovalId);
  const status = (['pending', 'authorized', 'paused', 'cancelled'] as const).find(
    (value) => value === preapproval.status
  );
  let current = card;
  if (status && status !== card.status) {
    current = { ...card, status, updatedAt: now.toISOString() };
    await save(current);
    // Cancelada ou pausada no Mercado Pago (cartão recusado, cancelamento por lá): não renova mais.
    if (status === 'cancelled' || status === 'paused') await markRenewal(current, true);
    else if (status === 'authorized' && card.status === 'paused') await markRenewal(current, false);
  }
  if (status === 'authorized' || status === 'cancelled' || status === 'paused')
    current = await applyPayments(current, await mpSearchAuthorizedPayments(token(), card.mpPreapprovalId), now);
  return current;
}

export async function cardOf(userId: string, id: string) {
  const [item] = await readCollectionBy<PlanCardSubscription>(COLLECTION, 'id', id);
  return item?.userId === userId ? item : undefined;
}

/** Assinatura no cartão que está cobrando o lojista agora (para cancelar). */
export async function activeCardOf(userId: string) {
  return (await readCollectionBy<PlanCardSubscription>(COLLECTION, 'userId', userId))
    .filter((item) => item.status === 'authorized' || item.status === 'paused')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** Para de cobrar o cartão. O plano continua valendo até o fim do mês já pago. */
export async function cancelPlanCard(userId: string, now = new Date()) {
  const card = await activeCardOf(userId);
  if (!card) return null;
  try {
    await mpCancelPreapproval(token(), card.mpPreapprovalId);
  } catch (error) {
    // Já cancelada no Mercado Pago (o aviso ainda não tinha chegado): segue para marcar aqui.
    const situation = await mpGetPreapproval(token(), card.mpPreapprovalId).catch(() => null);
    if (situation?.status !== 'cancelled') throw error;
  }
  const at = now.toISOString();
  await save({ ...card, status: 'cancelled', updatedAt: at });
  const reference = `${CARD_REFERENCE}${card.id}`;
  let endsAt: string | undefined;
  await mutateCollection<Subscription, undefined>('subscriptions', (items) => ({
    items: items.map((item) => {
      if (item.externalReference !== reference) return item;
      endsAt = item.currentPeriodEndsAt;
      return { ...item, renewalCancelled: true, cancelledAt: at, updatedAt: at };
    }),
    result: undefined
  }));
  return { endsAt };
}

/**
 * Avisos do Mercado Pago sobre as assinaturas no cartão (o roteador do webhook já conferiu a assinatura
 * HMAC). "subscription_preapproval": mudou a situação; "subscription_authorized_payment": cobrança do mês.
 * Devolve false quando o aviso não é de uma assinatura nossa.
 */
export async function handleCardWebhook(type: string, dataId: string) {
  if (type === 'subscription_preapproval') {
    const card = (await readCollection<PlanCardSubscription>(COLLECTION)).find(
      (item) => item.mpPreapprovalId === dataId
    );
    if (!card) return false;
    await refreshPlanCard(card);
    return true;
  }
  if (type === 'subscription_authorized_payment') {
    const payment = await mpGetAuthorizedPayment(token(), dataId);
    const card = (await readCollection<PlanCardSubscription>(COLLECTION)).find(
      (item) => item.mpPreapprovalId === payment.preapproval_id
    );
    if (!card) return false;
    await applyPayments(card, [payment], new Date());
    return true;
  }
  return false;
}
