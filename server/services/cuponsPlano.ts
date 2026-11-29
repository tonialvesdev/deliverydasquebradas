import { SOFTWARE_PLANS, type SoftwarePlanId } from '../../src/config/planos';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { mutateCollection, readCollection } from '../database/repository';

/**
 * Cupons de desconto dos planos, criados pelo administrador: um código com a porcentagem, os planos em que vale,
 * a validade, o limite de usos e se vale só no primeiro pagamento da conta. Valem no Pix do plano (no cartão o
 * valor da assinatura é fixo no Mercado Pago). O uso conta quando o Pix com o cupom é pago.
 */

export const PLAN_COUPONS = 'plan-coupons';
export type CouponPlan = SoftwarePlanId | 'meta_pixel';

export interface PlanCoupon {
  id: string;
  /** Sempre em maiúsculas, sem espaços. */
  code: string;
  percentOff: number;
  /** Planos em que vale; vazio: todos. */
  plans: CouponPlan[];
  firstPaymentOnly: boolean;
  maxUses?: number;
  uses: number;
  /** Último dia em que vale (AAAA-MM-DD, Brasília). */
  expiresOn?: string;
  active: boolean;
  createdAt: string;
}

export class CouponError extends Error {}

export const normalizeCode = (value: unknown) =>
  typeof value === 'string'
    ? value
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 24)
    : '';

const PLANS: CouponPlan[] = [...SOFTWARE_PLANS, 'meta_pixel'];

/** Confere o cupom enviado pelo painel. Devolve null quando algo está fora do formato. */
export function parsePlanCoupon(raw: unknown, newId: () => string, now = new Date()): PlanCoupon | null {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const code = normalizeCode(input.code);
  const percentOff = Math.round(Number(input.percentOff));
  // Até 90%: um cupom de 100% liberaria o plano sem Pix (para isso existe a ativação à mão).
  if (code.length < 3 || !Number.isFinite(percentOff) || percentOff < 1 || percentOff > 90) return null;
  const plans = Array.isArray(input.plans) ? input.plans.filter((id): id is CouponPlan => PLANS.includes(id)) : [];
  const maxUses =
    input.maxUses === undefined || input.maxUses === null || input.maxUses === '' ? undefined : Number(input.maxUses);
  if (maxUses !== undefined && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100_000)) return null;
  const expiresOn = typeof input.expiresOn === 'string' && input.expiresOn ? input.expiresOn : undefined;
  if (expiresOn && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || expiresOn < saoPauloDay(now))) return null;
  return {
    id: newId(),
    code,
    percentOff,
    plans,
    firstPaymentOnly: input.firstPaymentOnly !== false,
    ...(maxUses !== undefined ? { maxUses } : {}),
    uses: 0,
    ...(expiresOn ? { expiresOn } : {}),
    active: true,
    createdAt: now.toISOString()
  };
}

/** O cupom vale para esta compra? Devolve o cupom ou explica por que não. */
export function checkCoupon(
  coupon: PlanCoupon | undefined,
  planId: CouponPlan,
  alreadyPaid: boolean,
  now = new Date()
): PlanCoupon {
  if (!coupon || !coupon.active) throw new CouponError('Cupom não encontrado. Confira o código.');
  if (coupon.expiresOn && coupon.expiresOn < saoPauloDay(now)) throw new CouponError('Este cupom já venceu.');
  if (coupon.maxUses !== undefined && coupon.uses >= coupon.maxUses)
    throw new CouponError('Este cupom já foi usado o máximo de vezes.');
  if (coupon.plans.length && !coupon.plans.includes(planId))
    throw new CouponError('Este cupom não vale para este plano.');
  if (coupon.firstPaymentOnly && alreadyPaid) throw new CouponError('Este cupom vale só no primeiro pagamento.');
  return coupon;
}

/** Valor com o desconto, em centavos (nunca abaixo de R$ 1,00). */
export const discounted = (amountCents: number, percentOff: number) =>
  Math.max(100, Math.round(amountCents * (1 - percentOff / 100)));

export async function couponByCode(code: string) {
  const normalized = normalizeCode(code);
  return normalized
    ? (await readCollection<PlanCoupon>(PLAN_COUPONS)).find((item) => item.code === normalized)
    : undefined;
}

/** Pix com o cupom foi pago: conta um uso. */
export async function countCouponUse(code: string) {
  const normalized = normalizeCode(code);
  if (!normalized) return;
  await mutateCollection<PlanCoupon, true>(PLAN_COUPONS, (items) => {
    const index = items.findIndex((item) => item.code === normalized);
    if (index < 0) return null;
    const next = [...items];
    next[index] = { ...items[index], uses: items[index].uses + 1 };
    return { items: next, result: true };
  });
}
