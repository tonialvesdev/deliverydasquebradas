import type { Coupon, CouponKind } from '../../src/types';
import { normalizeCouponCode } from '../../src/utils/coupons';

export type CouponFields = Pick<
  Coupon,
  'code' | 'kind' | 'value' | 'minimumOrder' | 'maxUses' | 'onePerCustomer' | 'firstOrderOnly' | 'active' | 'expiresOn'
>;

const KINDS: CouponKind[] = ['percent', 'fixed', 'free_delivery'];
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : NaN);
const cents = (value: number) => Math.round(value * 100) / 100;

/** Cupom enviado pelo painel. */
export function parseCoupon(body: unknown): { value: CouponFields } | { error: string } {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const code = normalizeCouponCode(typeof input.code === 'string' ? input.code : '');
  if (code.length < 3) return { error: 'O código precisa ter pelo menos 3 letras ou números.' };
  const kind = KINDS.includes(input.kind as CouponKind) ? (input.kind as CouponKind) : null;
  if (!kind) return { error: 'Escolha o tipo de desconto.' };

  const value = kind === 'free_delivery' ? 0 : number(input.value);
  if (kind === 'percent' && !(value >= 1 && value <= 100))
    return { error: 'O percentual precisa ficar entre 1% e 100%.' };
  if (kind === 'fixed' && !(value > 0 && value <= 10_000)) return { error: 'Informe o valor do desconto.' };

  const minimumOrder = input.minimumOrder === undefined || input.minimumOrder === null ? 0 : number(input.minimumOrder);
  if (!(minimumOrder >= 0 && minimumOrder <= 100_000)) return { error: 'Pedido mínimo inválido.' };

  const maxUses =
    input.maxUses === undefined || input.maxUses === null || input.maxUses === '' ? undefined : number(input.maxUses);
  if (maxUses !== undefined && !(Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= 1_000_000))
    return { error: 'O limite de usos precisa ser um número inteiro a partir de 1.' };

  const expiresOn = typeof input.expiresOn === 'string' && input.expiresOn ? input.expiresOn : undefined;
  if (expiresOn && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || Number.isNaN(Date.parse(`${expiresOn}T00:00:00`))))
    return { error: 'Data de validade inválida.' };

  return {
    value: {
      code,
      kind,
      value: cents(value),
      minimumOrder: cents(minimumOrder),
      maxUses,
      onePerCustomer: input.onePerCustomer === true,
      firstOrderOnly: input.firstOrderOnly === true || undefined,
      active: input.active !== false,
      expiresOn
    }
  };
}
