import type { StorefrontOrder } from '../types';
import { orderConsumption, round2, round3, type Ingredient, type Recipe } from './estoque';
import { saoPauloDay } from './orderStatus';

/**
 * Previsão de demanda e lista de compras. Para cada um dos próximos dias, a média do mesmo dia da semana nas
 * últimas semanas (só as semanas em que a loja já vendia pelo sistema): pedidos, faturamento, unidades de cada prato
 * e o consumo de cada insumo pelas fichas técnicas (com os complementos que costumam sair). A lista de compras é o
 * consumo previsto mais o estoque mínimo, menos o que já está no estoque.
 *
 * É média simples, sem feriado nem clima: serve de ponto de partida, e a tela diz isso.
 */

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const weekdayName = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];

export type ForecastDay = { day: string; weekday: string; orders: number; revenue: number; basedOnWeeks: number };
export type ShoppingItem = {
  ingredientId: string;
  name: string;
  unit: Ingredient['unit'];
  need: number;
  stock: number;
  minStock: number;
  buy: number;
};
export type DemandForecast = {
  days: ForecastDay[];
  products: { name: string; quantity: number }[];
  shopping: ShoppingItem[];
  /** Semanas de histórico usadas (a menor entre os dias). 0 = loja nova, sem previsão. */
  weeks: number;
  hasRecipes: boolean;
};

export function demandForecast(input: {
  orders: StorefrontOrder[];
  recipes: Recipe[];
  ingredients: Ingredient[];
  /** Primeiro dia da previsão (normalmente amanhã). */
  start: string;
  days?: number;
  weeks?: number;
}): DemandForecast {
  const horizon = input.days ?? 7;
  const weeks = input.weeks ?? 4;
  const valid = input.orders.filter((order) => order.status !== 'cancelled' && !order.totalPending);
  const byDay = new Map<string, StorefrontOrder[]>();
  for (const order of valid) {
    const day = saoPauloDay(order.createdAt);
    byDay.set(day, [...(byDay.get(day) ?? []), order]);
  }
  const firstDay = [...byDay.keys()].sort()[0];
  const products = new Map<string, number>();
  const consumption = new Map<string, number>();
  const days: ForecastDay[] = [];

  for (let offset = 0; offset < horizon; offset++) {
    const day = shiftDay(input.start, offset);
    const past = Array.from({ length: weeks }, (_, index) => shiftDay(day, -7 * (index + 1))).filter(
      (pastDay) => firstDay && pastDay >= firstDay && pastDay < input.start
    );
    const history = past.map((pastDay) => byDay.get(pastDay) ?? []);
    const count = history.length || 1;
    const orders = history.reduce((sum, list) => sum + list.length, 0) / count;
    const revenue =
      history.reduce((sum, list) => sum + list.reduce((total, order) => total + order.total, 0), 0) / count;
    for (const list of history)
      for (const order of list) {
        for (const item of order.items) products.set(item.name, (products.get(item.name) ?? 0) + item.quantity / count);
        for (const line of orderConsumption(order, input.recipes))
          consumption.set(line.ingredientId, (consumption.get(line.ingredientId) ?? 0) + line.quantity / count);
      }
    days.push({
      day,
      weekday: weekdayName(day),
      orders: Math.round(orders),
      revenue: round2(revenue),
      basedOnWeeks: past.length
    });
  }

  const shopping = input.ingredients
    .map((ingredient): ShoppingItem => {
      const need = round3(consumption.get(ingredient.id) ?? 0);
      return {
        ingredientId: ingredient.id,
        name: ingredient.name,
        unit: ingredient.unit,
        need,
        stock: ingredient.stock,
        minStock: ingredient.minStock,
        buy: round3(Math.max(0, need + ingredient.minStock - ingredient.stock))
      };
    })
    .filter((item) => item.need > 0 || item.buy > 0)
    .sort((a, b) => b.buy - a.buy || a.name.localeCompare(b.name, 'pt-BR'));

  return {
    days,
    products: [...products]
      .map(([name, quantity]) => ({ name, quantity: Math.round(quantity) }))
      .filter((item) => item.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity),
    shopping,
    weeks: days.length ? Math.min(...days.map((item) => item.basedOnWeeks)) : 0,
    hasRecipes: input.recipes.some((recipe) => recipe.lines.length)
  };
}

/** Texto da lista de compras para mandar ao fornecedor (WhatsApp). */
export function shoppingText(storeName: string, items: ShoppingItem[], from: string, to: string) {
  const format = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  const toBuy = items.filter((item) => item.buy > 0);
  const day = (value: string) => value.split('-').reverse().slice(0, 2).join('/');
  return [
    `Pedido de compra — ${storeName} (para ${day(from)} a ${day(to)})`,
    ...toBuy.map((item) => `- ${item.name}: ${format(item.buy)} ${item.unit}`)
  ].join('\n');
}
