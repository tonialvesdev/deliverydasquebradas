import type { MenuProduct } from '../types';
import { weekMinute } from './horario';
import { startingPrice } from './productOptions';

/**
 * Promoções programadas do cardápio digital: desconto em produtos escolhidos, em dias e
 * horários da semana (fuso de São Paulo). Ex.: "Terça da pizza: 20% nas pizzas, das 18h às 23h"
 * ou "Combo do dia: X-Burguer por R$ 19,90 às segundas".
 *
 * - percent: desconto sobre o item inteiro (preço base + complementos);
 * - price: preço promocional no lugar do preço base (complementos somam normalmente).
 */

export interface Promotion {
  id: string;
  businessId: string;
  name: string;
  kind: 'percent' | 'price';
  value: number;
  productIds: string[];
  /** Dias da semana (0 = domingo). */
  days: number[];
  start: string;
  end: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PromotionInput = Pick<
  Promotion,
  'name' | 'kind' | 'value' | 'productIds' | 'days' | 'start' | 'end' | 'active'
>;

export const MAX_PROMOTIONS = 50;
const validTime = (time: unknown): time is string => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const cents = (value: number) => Math.round(value * 100) / 100;

export function sanitizePromotion(
  value: unknown,
  products: Pick<MenuProduct, 'id' | 'price' | 'optionGroups'>[]
): { value: PromotionInput } | { error: string } {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 50) : '';
  const kind = input.kind === 'price' ? 'price' : input.kind === 'percent' ? 'percent' : null;
  const amount = typeof input.value === 'number' ? input.value : Number(String(input.value ?? '').replace(',', '.'));
  const known = new Set(products.map((product) => product.id));
  const productIds = Array.isArray(input.productIds)
    ? [...new Set(input.productIds.filter((id): id is string => typeof id === 'string' && known.has(id)))]
    : [];
  const days = Array.isArray(input.days)
    ? [...new Set(input.days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : [];
  if (!name) return { error: 'Dê um nome para a promoção (ex.: Terça da pizza).' };
  if (!kind) return { error: 'Escolha o tipo de desconto.' };
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Informe o valor do desconto.' };
  if (kind === 'percent' && amount > 90) return { error: 'O desconto vai até 90%.' };
  if (!productIds.length) return { error: 'Escolha pelo menos um produto.' };
  if (!days.length) return { error: 'Escolha pelo menos um dia da semana.' };
  if (!validTime(input.start) || !validTime(input.end) || input.start === input.end)
    return { error: 'Informe o horário de início e de fim (ex.: 18:00 às 23:00).' };
  if (kind === 'price') {
    const higher = products.filter(
      (product) => productIds.includes(product.id) && amount >= product.price && product.price > 0
    );
    if (higher.length)
      return { error: 'O preço promocional precisa ser menor que o preço atual dos produtos escolhidos.' };
  }
  return {
    value: {
      name,
      kind,
      value: cents(amount),
      productIds,
      days,
      start: input.start,
      end: input.end,
      active: input.active !== false
    }
  };
}

/** A promoção vale agora? Um horário que termina antes de começar passa da meia-noite (vale o dia do início). */
export function promotionActive(promotion: Pick<Promotion, 'active' | 'days' | 'start' | 'end'>, now = new Date()) {
  if (!promotion.active) return false;
  const current = weekMinute(now);
  return promotion.days.some((day) => {
    const start = day * 1440 + minutes(promotion.start);
    let end = day * 1440 + minutes(promotion.end);
    if (end <= start) end += 1440;
    // Sábado 22:00 até domingo 02:00 dá a volta na semana.
    return (current >= start && current < end) || (current + 7 * 1440 >= start && current + 7 * 1440 < end);
  });
}

/** Produto com a promoção aplicada (o menor preço quando há mais de uma). */
export function applyPromotions<T extends MenuProduct>(products: T[], promotions: Promotion[], now = new Date()): T[] {
  const live = promotions.filter((promotion) => promotionActive(promotion, now));
  if (!live.length) return products;
  return products.map((product) => {
    let best: T | null = null;
    const original = startingPrice(product);
    for (const promotion of live) {
      if (!promotion.productIds.includes(product.id)) continue;
      const candidate =
        promotion.kind === 'percent'
          ? { ...product, discountPercent: promotion.value }
          : { ...product, price: Math.min(product.price, promotion.value), discountPercent: undefined };
      if (startingPrice(candidate) >= original && !(promotion.kind === 'percent' && original === 0)) continue;
      if (!best || startingPrice(candidate) < startingPrice(best))
        best = { ...candidate, promotion: { name: promotion.name, originalPrice: original, until: promotion.end } };
    }
    return best ?? product;
  });
}

const DAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** "Ter e qui · 18:00 às 23:00" */
export function promotionSchedule(promotion: Pick<Promotion, 'days' | 'start' | 'end'>) {
  const days =
    promotion.days.length === 7
      ? 'Todos os dias'
      : promotion.days
          .map((day) => DAY_SHORT[day])
          .join(', ')
          .replace(/, ([^,]*)$/, ' e $1');
  return `${days.charAt(0).toUpperCase()}${days.slice(1)} · ${promotion.start} às ${promotion.end}`;
}
