import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { recipeId, type Ingredient, type Recipe } from './estoque';
import { demandForecast, shoppingText } from './previsao';

let n = 0;
/** Pedido às 19h de São Paulo do dia informado. */
const pedido = (dia: string, quantidade = 1, parcial: Partial<StorefrontOrder> = {}) =>
  ({
    id: `o${++n}`,
    status: 'finished',
    createdAt: new Date(`${dia}T19:00:00-03:00`).toISOString(),
    total: 50 * quantidade,
    items: [{ productId: 'pizza', name: 'Pizza', quantity: quantidade, unitPrice: 50, total: 50 * quantidade }],
    ...parcial
  }) as StorefrontOrder;
const queijo = { id: 'q', name: 'Queijo', unit: 'kg', stock: 1, minStock: 0.5 } as Ingredient;
const fichas = [
  { id: recipeId('pizza'), productId: 'pizza', lines: [{ ingredientId: 'q', quantity: 0.2 }] }
] as Recipe[];

describe('previsão e compras', () => {
  it('média do mesmo dia da semana nas últimas semanas, só desde o primeiro pedido', () => {
    // Previsão a partir de segunda 16/11. Segundas anteriores: 09/11 (3 pedidos), 02/11 (1), 26/10 (2).
    const pedidos = [
      ...[1, 2, 3].map(() => pedido('2026-11-09')),
      pedido('2026-11-02'),
      ...[1, 2].map(() => pedido('2026-10-26')),
      pedido('2026-11-10'), // terça
      pedido('2026-11-09', 1, { status: 'cancelled' })
    ];
    const previsao = demandForecast({
      orders: pedidos,
      recipes: fichas,
      ingredients: [queijo],
      start: '2026-11-16',
      days: 2
    });
    expect(previsao.days[0]).toMatchObject({ weekday: 'segunda', orders: 2, revenue: 100, basedOnWeeks: 3 });
    // Terça: 10/11, 03/11 e 27/10 (todas depois do primeiro pedido, 26/10).
    expect(previsao.days[1]).toMatchObject({ weekday: 'terça', basedOnWeeks: 3 });
    expect(previsao.weeks).toBe(3);
  });

  it('lista de compras: consumo previsto + estoque mínimo − estoque', () => {
    const pedidos = [pedido('2026-11-09', 10), pedido('2026-11-02', 10)];
    const previsao = demandForecast({
      orders: pedidos,
      recipes: fichas,
      ingredients: [queijo],
      start: '2026-11-16',
      days: 1
    });
    // 10 pizzas × 0,2 kg = 2 kg; + 0,5 mínimo − 1 em estoque = 1,5 kg.
    expect(previsao.shopping).toEqual([
      { ingredientId: 'q', name: 'Queijo', unit: 'kg', need: 2, stock: 1, minStock: 0.5, buy: 1.5 }
    ]);
    expect(previsao.products).toEqual([{ name: 'Pizza', quantity: 10 }]);
    expect(shoppingText('Pizzaria', previsao.shopping, '2026-11-16', '2026-11-22')).toBe(
      'Pedido de compra — Pizzaria (para 16/11 a 22/11)\n- Queijo: 1,5 kg'
    );
  });

  it('loja nova: sem histórico, sem previsão', () => {
    const previsao = demandForecast({
      orders: [pedido('2026-11-15')],
      recipes: [],
      ingredients: [],
      start: '2026-11-16'
    });
    expect(previsao.weeks).toBe(0);
    // Segunda ainda não tem nenhuma semana de histórico; o domingo (22/11) já tem a do dia 15.
    expect(previsao.days[0]).toMatchObject({ orders: 0, basedOnWeeks: 0 });
    expect(previsao.days.at(-1)).toMatchObject({ weekday: 'domingo', orders: 1, basedOnWeeks: 1 });
    expect(previsao.hasRecipes).toBe(false);
  });
});
