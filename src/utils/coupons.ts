import type { Coupon, PublicCoupon } from '../types';
import { saoPauloDay } from './orderStatus';

/**
 * Regras dos cupons, iguais no servidor (que decide) e no checkout (que só mostra a prévia).
 */

const cents = (value: number) => Math.round(value * 100) / 100;
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "  bem vindo10 " → "BEMVINDO10". Só letras e números, até 20 caracteres. */
export const normalizeCouponCode = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 20);

export function describeCoupon(coupon: Pick<Coupon, 'kind' | 'value' | 'minimumOrder'>) {
  const benefit =
    coupon.kind === 'free_delivery'
      ? 'Entrega grátis'
      : coupon.kind === 'percent'
        ? `${coupon.value}% de desconto`
        : `${brl(coupon.value)} de desconto`;
  return coupon.minimumOrder > 0 ? `${benefit} em pedidos a partir de ${brl(coupon.minimumOrder)}` : benefit;
}

export const publicCoupon = (coupon: Coupon): PublicCoupon => ({
  code: coupon.code,
  kind: coupon.kind,
  value: coupon.value,
  minimumOrder: coupon.minimumOrder,
  description: describeCoupon(coupon)
});

/** Desconto em reais. Nunca passa do valor que ele pode abater (itens, ou a taxa na entrega grátis). */
export function couponDiscount(coupon: Pick<Coupon, 'kind' | 'value'>, subtotal: number, deliveryFee: number) {
  if (coupon.kind === 'free_delivery') return cents(deliveryFee);
  if (coupon.kind === 'percent') return cents(Math.min(subtotal, (subtotal * Math.min(100, coupon.value)) / 100));
  return cents(Math.min(subtotal, coupon.value));
}

/** Data AAAA-MM-DD no relógio de quem está usando o painel (campos de data e períodos escolhidos na tela). */
export const localDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/**
 * Motivo para recusar o cupom, ou null se ele vale para este pedido.
 * `uses` são os pedidos (não cancelados) que já usaram o cupom; `customerUses`, os deste cliente.
 */
export function couponProblem(
  coupon: Coupon,
  context: {
    subtotal: number;
    fulfillment: 'delivery' | 'pickup' | 'table';
    now: Date;
    uses: number;
    customerUses: number;
    /** Pedidos (não cancelados) deste telefone na loja, com ou sem cupom. */
    customerOrders?: number;
  }
) {
  if (!coupon.active) return 'Este cupom não está mais ativo.';
  // Dia de Brasília, e não o do servidor: em UTC o cupom venceria às 21h do último dia.
  if (coupon.expiresOn && saoPauloDay(context.now) > coupon.expiresOn) return 'Este cupom expirou.';
  if (coupon.maxUses !== undefined && context.uses >= coupon.maxUses) return 'Este cupom já atingiu o limite de usos.';
  if (coupon.onePerCustomer && context.customerUses > 0) return 'Você já usou este cupom.';
  if (coupon.firstOrderOnly && (context.customerOrders ?? 0) > 0)
    return 'Este cupom vale só para a primeira compra na loja.';
  if (context.subtotal < coupon.minimumOrder)
    return `Este cupom vale para pedidos a partir de ${brl(coupon.minimumOrder)}.`;
  if (coupon.kind === 'free_delivery' && context.fulfillment !== 'delivery')
    return 'Este cupom é de entrega grátis e vale só para entrega.';
  return null;
}
