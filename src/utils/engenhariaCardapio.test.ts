import { describe, expect, it } from 'vitest';
import type { MenuProduct, StorefrontOrder } from '../types';
import { menuEngineering } from './engenhariaCardapio';
import { recipeId, type Ingredient, type Recipe } from './estoque';

const produto = (id: string, price: number) =>
  ({ id, businessId: 'b', name: id, category: 'Pizzas', price, available: true }) as MenuProduct;
// Insumo de R$ 1 por unidade: o custo do prato é a quantidade da ficha.
const insumo = { id: 'i', businessId: 'b', name: 'Base', unit: 'un', cost: 1 } as Ingredient;
const ficha = (productId: string, custo: number) =>
  ({
    id: recipeId(productId),
    businessId: 'b',
    productId,
    lines: [{ ingredientId: 'i', quantity: custo }],
    updatedAt: ''
  }) as Recipe;
let n = 0;
const venda = (productId: string, price: number, quantity: number) =>
  ({
    id: `o${++n}`,
    status: 'finished',
    createdAt: '2026-11-10T18:00:00Z',
    total: price * quantity,
    items: [{ productId, name: productId, quantity, unitPrice: price, total: price * quantity }]
  }) as StorefrontOrder;

describe('engenharia de cardápio', () => {
  it('classifica pela venda (70% da média) e pela margem média ponderada', () => {
    const produtos = [produto('estrela', 50), produto('burro', 30), produto('quebra', 60), produto('abacaxi', 20)];
    const fichas = [ficha('estrela', 20), ficha('burro', 25), ficha('quebra', 20), ficha('abacaxi', 18)];
    const pedidos = [venda('estrela', 50, 40), venda('burro', 30, 50), venda('quebra', 60, 5), venda('abacaxi', 20, 5)];
    const matriz = menuEngineering(produtos, pedidos, fichas, [insumo], '2026-11-01', '2026-11-30');
    const classe = Object.fromEntries(matriz.rows.map((row) => [row.productId, row.className]));
    expect(classe).toEqual({
      estrela: 'estrela',
      burro: 'burro-de-carga',
      quebra: 'quebra-cabeca',
      abacaxi: 'abacaxi'
    });
    // 100 unidades em 4 pratos: média 25, corte 17,5.
    expect(matriz.popularityCut).toBe(17.5);
    const estrela = matriz.rows.find((row) => row.productId === 'estrela')!;
    expect(estrela).toMatchObject({ quantity: 40, unitMargin: 30, totalMargin: 1200, mixPercent: 40 });
    // Ordenado pela margem total.
    expect(matriz.rows[0].productId).toBe('estrela');
  });

  it('prato sem ficha técnica fica fora da matriz e aparece na lista para cadastrar', () => {
    const matriz = menuEngineering(
      [produto('com', 40), produto('sem', 40)],
      [venda('com', 40, 3), venda('sem', 40, 9)],
      [ficha('com', 10)],
      [insumo],
      '2026-11-01',
      '2026-11-30'
    );
    expect(matriz.rows.map((row) => row.productId)).toEqual(['com']);
    expect(matriz.withoutRecipe).toEqual([{ name: 'sem', quantity: 9 }]);
  });

  it('prato com ficha e sem venda no período usa a margem do preço do cardápio', () => {
    const matriz = menuEngineering(
      [produto('novo', 45)],
      [],
      [ficha('novo', 15)],
      [insumo],
      '2026-11-01',
      '2026-11-30'
    );
    expect(matriz.rows[0]).toMatchObject({ quantity: 0, unitMargin: 30, className: 'quebra-cabeca' });
  });
});
