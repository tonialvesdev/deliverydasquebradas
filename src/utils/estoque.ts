import type { MenuProduct, StorefrontOrder } from '../types';
import { isCompletedOrderStatus, saoPauloDay } from './orderStatus';
import { startingPrice } from './productOptions';

/**
 * Ficha técnica, estoque e CMV (custo da mercadoria vendida). Regras puras, sem tela e sem banco:
 * o servidor usa para dar baixa nos pedidos e o painel usa para mostrar custo e margem.
 */

export type StockUnit = 'un' | 'g' | 'kg' | 'ml' | 'l';

export const STOCK_UNITS: { id: StockUnit; label: string }[] = [
  { id: 'un', label: 'unidade (un)' },
  { id: 'g', label: 'grama (g)' },
  { id: 'kg', label: 'quilo (kg)' },
  { id: 'ml', label: 'mililitro (ml)' },
  { id: 'l', label: 'litro (l)' }
];

export const isStockUnit = (value: unknown): value is StockUnit => STOCK_UNITS.some((unit) => unit.id === value);

/** Insumo: tudo o que entra nas receitas e acaba (queijo, farinha, embalagem). Custo é por unidade de medida. */
export interface Ingredient {
  id: string;
  businessId: string;
  name: string;
  unit: StockUnit;
  /** Custo de uma unidade de medida (R$ por kg, por un, por l…). */
  cost: number;
  stock: number;
  /** Abaixo (ou igual) deste valor o insumo entra nos alertas. Zero = sem alerta. */
  minStock: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeLine {
  ingredientId: string;
  quantity: number;
}

/** Ficha técnica de um produto do cardápio ou de uma opção (complemento) dele. */
export interface Recipe {
  id: string;
  businessId: string;
  productId: string;
  optionId?: string;
  lines: RecipeLine[];
  updatedAt: string;
}

export type StockMovementType = 'purchase' | 'adjustment' | 'loss' | 'sale' | 'return';

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  purchase: 'Compra',
  adjustment: 'Ajuste',
  loss: 'Perda',
  sale: 'Saída por venda',
  return: 'Devolução'
};

export interface StockMovement {
  id: string;
  businessId: string;
  ingredientId: string;
  ingredientName: string;
  type: StockMovementType;
  /** Variação do estoque: positiva entra, negativa sai. */
  quantity: number;
  /** Custo por unidade informado na compra. */
  unitCost?: number;
  reason?: string;
  orderId?: string;
  orderNumber?: number;
  by?: string;
  at: string;
}

export const recipeId = (productId: string, optionId?: string) =>
  optionId ? `option:${productId}:${optionId}` : `product:${productId}`;

export const round3 = (value: number) => Math.round(value * 1000) / 1000;
export const round2 = (value: number) => Math.round(value * 100) / 100;
export const round4 = (value: number) => Math.round(value * 10000) / 10000;

/** Número digitado por uma pessoa ("1,5", "0.25", "1.299,90", "-2"). NaN se não for número; vazio vale 0. */
export function parseDecimal(value: string) {
  const raw = value.trim().replace(/\s/g, '');
  if (!raw) return 0;
  if (!/^-?[\d.,]+$/.test(raw)) return NaN;
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(raw)
      ? raw.replace(/\./g, '')
      : raw;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export const isLowStock = (ingredient: Pick<Ingredient, 'stock' | 'minStock'>) =>
  ingredient.minStock > 0 && ingredient.stock <= ingredient.minStock;

/** "1,5 kg", "12 un". */
export function formatQuantity(value: number, unit: StockUnit) {
  return `${round3(value).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${unit}`;
}

/** Soma linhas do mesmo insumo e descarta quantidades zeradas. */
export function mergeLines(lines: RecipeLine[]): RecipeLine[] {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.ingredientId, (totals.get(line.ingredientId) ?? 0) + line.quantity);
  return [...totals.entries()]
    .map(([ingredientId, quantity]) => ({ ingredientId, quantity: round3(quantity) }))
    .filter((line) => line.quantity !== 0);
}

/** Linhas da ficha técnica de um item do pedido (produto + opções escolhidas), vezes a quantidade pedida. */
export function itemConsumption(
  item: StorefrontOrder['items'][number],
  recipes: Recipe[]
): { lines: RecipeLine[]; covered: boolean } {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  // Cada parte vem com quantas vezes entra no item: o produto uma vez, a opção quantas vezes foi escolhida (2x Bacon).
  const parts = [
    { recipe: byId.get(recipeId(item.productId)), times: 1 },
    ...(item.options ?? []).map((option) => ({
      recipe: byId.get(recipeId(item.productId, option.optionId)),
      times: option.quantity ?? 1
    }))
  ].filter((part): part is { recipe: Recipe; times: number } => Boolean(part.recipe && part.recipe.lines.length));
  const lines = parts.flatMap(({ recipe, times }) =>
    recipe.lines.map((line) => ({
      ingredientId: line.ingredientId,
      quantity: line.quantity * times * item.quantity
    }))
  );
  return { lines: mergeLines(lines), covered: Boolean(byId.get(recipeId(item.productId))?.lines.length) };
}

/** Tudo o que o pedido consome do estoque. */
export function orderConsumption(order: Pick<StorefrontOrder, 'items'>, recipes: Recipe[]): RecipeLine[] {
  return mergeLines(order.items.flatMap((item) => itemConsumption(item, recipes).lines));
}

/** Custo de uma lista de insumos com o custo atual de cada um. Insumo que não existe mais não custa nada. */
export function linesCost(lines: RecipeLine[], ingredients: Pick<Ingredient, 'id' | 'cost'>[]) {
  const costs = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient.cost]));
  return round2(lines.reduce((sum, line) => sum + line.quantity * (costs.get(line.ingredientId) ?? 0), 0));
}

/** Margem em R$ e em % do preço de venda. */
export function marginOf(price: number, cost: number) {
  const margin = round2(price - cost);
  return { margin, percent: price > 0 ? Math.round((margin / price) * 1000) / 10 : 0 };
}

export type ProductCost = {
  productId: string;
  name: string;
  category: string;
  /** Preço de venda; com complementos que definem o preço, é o "a partir de". */
  price: number;
  hasOptions: boolean;
  hasRecipe: boolean;
  cost: number;
  margin: number;
  marginPercent: number;
};

/** Custo e margem de cada produto do cardápio pela ficha técnica do próprio produto. */
export function productCosts(products: MenuProduct[], recipes: Recipe[], ingredients: Ingredient[]): ProductCost[] {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  return products.map((product) => {
    const recipe = byId.get(recipeId(product.id));
    const hasRecipe = Boolean(recipe?.lines.length);
    const price = startingPrice(product);
    const cost = hasRecipe ? linesCost(recipe!.lines, ingredients) : 0;
    const { margin, percent } = marginOf(price, cost);
    return {
      productId: product.id,
      name: product.name,
      category: product.category,
      price,
      hasOptions: Boolean(product.optionGroups?.length),
      hasRecipe,
      cost,
      margin: hasRecipe ? margin : 0,
      marginPercent: hasRecipe ? percent : 0
    };
  });
}

export type CmvReport = {
  from: string;
  to: string;
  orders: number;
  revenue: number;
  cmv: number;
  grossMargin: number;
  grossMarginPercent: number;
  /** Parte do faturamento dos itens vendidos que tem ficha técnica (0 a 100). O CMV só considera esses itens. */
  coveragePercent: number;
  products: { productId: string; name: string; quantity: number; revenue: number; cmv: number; hasRecipe: boolean }[];
  /** Produtos vendidos no período que não têm ficha técnica. */
  withoutRecipe: { productId: string; name: string; quantity: number; revenue: number }[];
};

/**
 * Relatório do período com os pedidos concluídos (dias de Brasília, extremos incluídos).
 * Faturamento é o total dos pedidos; o CMV soma o custo atual dos insumos das fichas técnicas dos itens vendidos.
 */
export function cmvReport(
  orders: StorefrontOrder[],
  recipes: Recipe[],
  ingredients: Ingredient[],
  from: string,
  to: string
): CmvReport {
  const selected = orders.filter((order) => {
    const day = saoPauloDay(order.createdAt);
    return (
      day >= from &&
      day <= to &&
      order.status === 'finished' &&
      isCompletedOrderStatus(order.status) &&
      !order.totalPending
    );
  });
  const rows = new Map<
    string,
    { productId: string; name: string; quantity: number; revenue: number; cmv: number; hasRecipe: boolean }
  >();
  let revenue = 0;
  let cmv = 0;
  let itemRevenue = 0;
  let coveredRevenue = 0;
  for (const order of selected) {
    revenue += order.total;
    for (const item of order.items) {
      const { lines, covered } = itemConsumption(item, recipes);
      const itemCost = linesCost(lines, ingredients);
      cmv += itemCost;
      itemRevenue += item.total;
      if (covered) coveredRevenue += item.total;
      // Item avulso (sem produto do cardápio) não tem id: cada nome é uma linha, em vez de todos somados numa só.
      const key = item.productId || `avulso:${item.name.trim().toLocaleLowerCase('pt-BR')}`;
      const row = rows.get(key) ?? {
        productId: item.productId,
        name: item.name,
        quantity: 0,
        revenue: 0,
        cmv: 0,
        hasRecipe: covered
      };
      row.quantity += item.quantity;
      row.revenue += item.total;
      row.cmv += itemCost;
      row.hasRecipe = row.hasRecipe || covered;
      rows.set(key, row);
    }
  }
  const products = [...rows.values()]
    .map((row) => ({ ...row, revenue: round2(row.revenue), cmv: round2(row.cmv) }))
    .sort((a, b) => b.revenue - a.revenue);
  const grossMargin = round2(revenue - cmv);
  return {
    from,
    to,
    orders: selected.length,
    revenue: round2(revenue),
    cmv: round2(cmv),
    grossMargin,
    grossMarginPercent: revenue > 0 ? Math.round((grossMargin / revenue) * 1000) / 10 : 0,
    coveragePercent: itemRevenue > 0 ? Math.round((coveredRevenue / itemRevenue) * 1000) / 10 : 0,
    products,
    withoutRecipe: products
      .filter((row) => !row.hasRecipe)
      .map(({ productId, name, quantity, revenue: value }) => ({ productId, name, quantity, revenue: value }))
  };
}
