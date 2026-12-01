import { randomUUID } from 'node:crypto';
import type { Subscription, User } from '../../src/types';
import { PIXEL_ADDON, PLAN_CATALOG, SOFTWARE_PLANS, type SoftwarePlanId } from '../../src/config/planos';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { mpCreatePix, mpGetPayment, mpPaymentStatus, mpValidSignature } from './payments/mercadoPago';
import { notifyPlanPayment } from './avisoPagamento';
import { checkCoupon, countCouponUse, couponByCode, discounted } from './cuponsPlano';

/**
 * Pagamento dos planos por Pix na conta do Mercado Pago do Delivery das Quebradas (não da loja).
 * O lojista toca em "Pagar agora", recebe o QR Code e o copia e cola; pago, o plano vale mais 1 mês.
 * Não é débito automático: todo mês ele paga de novo (o painel avisa perto do vencimento).
 *
 * Variáveis de ambiente:
 * - MP_PLANOS_ACCESS_TOKEN: access token de produção da aplicação do Delivery das Quebradas no Mercado Pago.
 * - MP_PLANOS_WEBHOOK_SECRET: "assinatura secreta" dos webhooks da aplicação. Sem ela o aviso também
 *   é aceito, porque a situação do pagamento é sempre consultada no próprio Mercado Pago.
 */
export const planPixEnabled = () => Boolean(process.env.MP_PLANOS_ACCESS_TOKEN?.trim());
const token = () => process.env.MP_PLANOS_ACCESS_TOKEN!.trim();

const COLLECTION = 'plan-charges';
/** Tempo para pagar o QR Code. Vencido, o lojista gera outro com um toque. */
const PIX_MINUTES = 30;

/** O que se paga por Pix: um plano do sistema ou só o Pixel da Meta (adicional do Essencial). */
export type ChargeItemId = SoftwarePlanId | 'meta_pixel';

export type PlanCharge = {
  id: string;
  userId: string;
  planId: ChargeItemId;
  /** Essencial com o Pixel da Meta no mesmo Pix (o lojista marcou a caixa). */
  withPixel?: boolean;
  amountCents: number;
  mpPaymentId: string;
  qrCode: string;
  qrCodeBase64: string;
  expiresAt: string;
  status: 'pending' | 'paid' | 'expired' | 'failed';
  paidAt?: string;
  /** Até quando o plano ficou pago com este Pix. */
  periodEndsAt?: string;
  /** Cupom de desconto usado neste Pix (e a porcentagem). */
  couponCode?: string;
  percentOff?: number;
  createdAt: string;
  updatedAt: string;
};

export class PlanPixError extends Error {}

/** O que a tela recebe: sem dados internos do Mercado Pago. */
export const publicPlanCharge = (charge: PlanCharge) => ({
  id: charge.id,
  planId: charge.planId,
  withPixel: charge.withPixel,
  amountCents: charge.amountCents,
  qrCode: charge.qrCode,
  qrCodeBase64: charge.qrCodeBase64,
  expiresAt: charge.expiresAt,
  status: charge.status,
  periodEndsAt: charge.periodEndsAt,
  couponCode: charge.couponCode,
  percentOff: charge.percentOff
});

/** Mesmo dia no mês seguinte (31/01 + 1 mês = 28 ou 29/02). */
export function addOneMonth(from: Date) {
  const date = new Date(from);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 1);
  if (date.getUTCDate() !== day) date.setUTCDate(0);
  return date;
}

/**
 * Pix pago: o mesmo plano ganha 1 mês a partir do fim do período pago (pagar antes não perde dias);
 * outro plano começa hoje e encerra os demais planos do sistema (troca de plano). O Pixel da Meta é um
 * adicional: não encerra nada. `fixedEnd` faz o Pixel pago junto com o Essencial vencer no mesmo dia.
 */
export function applyPlanPayment(
  subscriptions: Subscription[],
  userId: string,
  planId: ChargeItemId,
  now = new Date(),
  fixedEnd?: string
): { items: Subscription[]; endsAt: string } {
  const at = now.toISOString();
  const software = SOFTWARE_PLANS.includes(planId as SoftwarePlanId);
  const isActive = (item: Subscription) =>
    item.userId === userId &&
    item.status === 'active' &&
    (!item.currentPeriodEndsAt || Date.parse(item.currentPeriodEndsAt) >= now.getTime());
  const same = subscriptions
    .filter((item) => isActive(item) && item.planId === planId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const base = same?.currentPeriodEndsAt
    ? new Date(Math.max(Date.parse(same.currentPeriodEndsAt), now.getTime()))
    : now;
  // Com data fixa, não encurta um período já pago além dela.
  const endsAt = fixedEnd
    ? new Date(Math.max(Date.parse(fixedEnd), Date.parse(same?.currentPeriodEndsAt ?? fixedEnd))).toISOString()
    : addOneMonth(base).toISOString();
  const updated: Subscription = same
    ? { ...same, currentPeriodEndsAt: endsAt, renewalCancelled: undefined, cancelledAt: undefined, updatedAt: at }
    : {
        id: randomUUID(),
        userId,
        planId,
        status: 'active',
        startedAt: at,
        currentPeriodEndsAt: endsAt,
        createdAt: at,
        updatedAt: at
      };
  const items = subscriptions
    .filter((item) => item.id !== updated.id)
    .map((item) =>
      software && isActive(item) && item.planId !== planId && SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId)
        ? { ...item, status: 'cancelled' as const, cancelledAt: at, updatedAt: at }
        : item
    );
  return { items: [...items, updated], endsAt };
}

function notificationUrl() {
  const base = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '');
  return base?.startsWith('https://') ? `${base}/api/billing/mercadopago/webhook?source_news=webhooks` : undefined;
}

/** Valor e descrição do que vai ser pago. O Pixel só soma ao Essencial (nos outros planos já vem incluído). */
export function chargeItem(planId: ChargeItemId, withPixel = false) {
  if (planId === 'meta_pixel')
    return {
      amountCents: Math.round(PIXEL_ADDON.price * 100),
      description: 'Delivery das Quebradas - Pixel da Meta (1 mês)',
      withPixel: false
    };
  const plan = PLAN_CATALOG.find((item) => item.id === planId);
  if (!plan) throw new PlanPixError('Plano inválido.');
  const pixel = withPixel && planId === 'essential';
  return {
    amountCents: Math.round((plan.price + (pixel ? PIXEL_ADDON.price : 0)) * 100),
    description: `Delivery das Quebradas - plano ${plan.name}${pixel ? ' + Pixel da Meta' : ''} (1 mês)`,
    withPixel: pixel
  };
}

/**
 * Cupom para esta compra: confere e devolve a porcentagem (lança CouponError quando não vale). "Já pagou" conta o
 * Pix e o cartão: quem já pagou no cartão não usa o cupom de primeiro pagamento no Pix.
 */
export async function couponFor(owner: User, planId: ChargeItemId, code: string, now = new Date()) {
  const [charges, cards] = await Promise.all([
    readCollectionBy<PlanCharge>(COLLECTION, 'userId', owner.id),
    readCollectionBy<{ appliedPayments?: string[]; received?: unknown[] }>(
      'plan-card-subscriptions',
      'userId',
      owner.id
    )
  ]);
  const alreadyPaid =
    charges.some((charge) => charge.status === 'paid') ||
    cards.some((card) => (card.received?.length ?? 0) > 0 || (card.appliedPayments?.length ?? 0) > 0);
  return checkCoupon(await couponByCode(code), planId, alreadyPaid, now);
}

/** Gera (ou reaproveita, se ainda dá tempo de pagar) o Pix do plano escolhido. */
export async function createPlanPix(
  owner: User,
  planId: ChargeItemId,
  now = new Date(),
  withPixel = false,
  couponCode = ''
) {
  const item = chargeItem(planId, withPixel);
  const coupon = couponCode ? await couponFor(owner, planId, couponCode, now) : undefined;
  const amountCents = coupon ? discounted(item.amountCents, coupon.percentOff) : item.amountCents;
  const reusable = (await readCollectionBy<PlanCharge>(COLLECTION, 'userId', owner.id)).find(
    (charge) =>
      charge.status === 'pending' &&
      charge.planId === planId &&
      Boolean(charge.withPixel) === item.withPixel &&
      charge.amountCents === amountCents &&
      (charge.couponCode ?? '') === (coupon?.code ?? '') &&
      Date.parse(charge.expiresAt) - now.getTime() > 5 * 60_000
  );
  if (reusable) return reusable;

  const id = randomUUID();
  const expiresAt = new Date(now.getTime() + PIX_MINUTES * 60_000);
  const payment = await mpCreatePix(token(), {
    amountCents,
    description: coupon ? `${item.description} - cupom ${coupon.code}` : item.description,
    externalReference: `plano:${id}`,
    expiresAt,
    payerEmail: owner.email,
    payerName: owner.name,
    notificationUrl: notificationUrl(),
    idempotencyKey: `plano-${id}`
  });
  const data = payment.point_of_interaction?.transaction_data;
  if (!data?.qr_code)
    throw new PlanPixError(
      'O Mercado Pago não devolveu o QR Code. Confira se a conta do Delivery das Quebradas tem uma chave Pix cadastrada.'
    );
  const at = now.toISOString();
  const charge: PlanCharge = {
    id,
    userId: owner.id,
    planId,
    ...(item.withPixel ? { withPixel: true } : {}),
    ...(coupon ? { couponCode: coupon.code, percentOff: coupon.percentOff } : {}),
    amountCents,
    mpPaymentId: String(payment.id),
    qrCode: data.qr_code,
    qrCodeBase64: data.qr_code_base64 ?? '',
    expiresAt: expiresAt.toISOString(),
    status: 'pending',
    createdAt: at,
    updatedAt: at
  };
  await mutateCollection<PlanCharge, undefined>(COLLECTION, (items) => ({
    // Pix antigos não pagos do mesmo lojista saem do caminho (o Mercado Pago os vence sozinho).
    items: [
      ...items.map((item) =>
        item.userId === owner.id && item.status === 'pending'
          ? { ...item, status: 'expired' as const, updatedAt: at }
          : item
      ),
      charge
    ],
    result: undefined
  }));
  return charge;
}

/**
 * Consulta o pagamento no Mercado Pago e, se foi pago, libera o plano (uma vez só, mesmo com
 * aviso repetido ou consulta ao mesmo tempo). Também vale para um Pix já tirado do caminho:
 * se o lojista pagou o QR Code antigo, o pagamento conta do mesmo jeito.
 */
export async function refreshPlanPix(charge: PlanCharge, now = new Date()): Promise<PlanCharge> {
  if (charge.status === 'paid') return charge;
  const payment = await mpGetPayment(token(), charge.mpPaymentId);
  const status = mpPaymentStatus(payment.status);
  const at = now.toISOString();
  if (status === 'paid') {
    const paid = await mutateCollection<PlanCharge, PlanCharge | null>(COLLECTION, (items) => {
      const index = items.findIndex((item) => item.id === charge.id);
      if (index < 0 || items[index].status === 'paid') return null;
      const next = [...items];
      next[index] = { ...items[index], status: 'paid', paidAt: payment.date_approved ?? at, updatedAt: at };
      return { items: next, result: next[index] };
    });
    if (!paid) return (await readCollectionBy<PlanCharge>(COLLECTION, 'id', charge.id))[0] ?? charge;
    const endsAt = await mutateCollection<Subscription, string>('subscriptions', (items) => {
      const outcome = applyPlanPayment(items, paid.userId, paid.planId, now);
      // Pixel pago junto com o Essencial: vence no mesmo dia que o plano.
      if (!paid.withPixel) return { items: outcome.items, result: outcome.endsAt };
      const pixel = applyPlanPayment(outcome.items, paid.userId, 'meta_pixel', now, outcome.endsAt);
      return { items: pixel.items, result: outcome.endsAt };
    });
    const done = { ...paid, periodEndsAt: endsAt ?? undefined };
    if (paid.couponCode) await countCouponUse(paid.couponCode);
    notifyPlanPayment({
      userId: paid.userId,
      planId: paid.planId,
      withPixel: paid.withPixel,
      amountCents: paid.amountCents,
      method: 'Pix'
    });
    await mutateCollection<PlanCharge, undefined>(COLLECTION, (items) => ({
      items: items.map((item) => (item.id === done.id ? done : item)),
      result: undefined
    }));
    return done;
  }
  if ((status === 'expired' || status === 'failed') && charge.status === 'pending') {
    const closed = { ...charge, status, updatedAt: at } as PlanCharge;
    await mutateCollection<PlanCharge, undefined>(COLLECTION, (items) => ({
      items: items.map((item) => (item.id === charge.id ? closed : item)),
      result: undefined
    }));
    return closed;
  }
  return charge;
}

/** Pix do plano de um lojista (outro lojista não vê). */
export async function planChargeOf(userId: string, id: string) {
  const [charge] = await readCollectionBy<PlanCharge>(COLLECTION, 'id', id);
  return charge?.userId === userId ? charge : undefined;
}

type WebhookInput = {
  query: Record<string, unknown>;
  body: unknown;
  signature?: string;
  requestId?: string;
};

const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);

/** Aviso do Mercado Pago na conta do Delivery das Quebradas. Devolve o código HTTP da resposta. */
export async function handlePlanWebhook({ query, body, signature, requestId }: WebhookInput): Promise<number> {
  if (!planPixEnabled()) return 404;
  const payload = (body && typeof body === 'object' ? body : {}) as { type?: unknown; data?: { id?: unknown } };
  const dataId = text(query['data.id']) ?? text(payload.data?.id);
  const secret = process.env.MP_PLANOS_WEBHOOK_SECRET?.trim();
  if (secret && !mpValidSignature(secret, signature, requestId, dataId)) return 401;
  const type = text(query.type) ?? text(payload.type) ?? text(query.topic);
  if (!dataId) return 200;
  // Assinatura no cartão (cobrança mensal): ver planosCartao.ts.
  if (type?.startsWith('subscription_')) {
    try {
      await (await import('./planosCartao')).handleCardWebhook(type, dataId);
      return 200;
    } catch {
      return 500;
    }
  }
  if (type !== 'payment') return 200;
  const charge = (await readCollection<PlanCharge>(COLLECTION)).find((item) => item.mpPaymentId === dataId);
  if (!charge) return 200;
  try {
    await refreshPlanPix(charge);
    return 200;
  } catch {
    // Mercado Pago fora do ar: 500 faz ele avisar de novo mais tarde.
    return 500;
  }
}
