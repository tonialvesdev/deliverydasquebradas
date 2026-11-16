import type { MenuProduct, StorefrontOrder } from '../../src/types';
import { menuEngineering } from '../../src/utils/engenhariaCardapio';
import { demandForecast } from '../../src/utils/previsao';
import type { Ingredient, Recipe } from '../../src/utils/estoque';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { readCollectionBy } from '../database/repository';
import { INGREDIENTS, RECIPES } from './stock';

/** Relatórios calculados pelo sistema que o painel mostra e que os agentes de IA explicam. */

const DAY = 86_400_000;

async function storeData(businessId: string) {
  const [products, orders, recipes, ingredients] = await Promise.all([
    readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId),
    readCollectionBy<Recipe>(RECIPES, 'businessId', businessId),
    readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', businessId)
  ]);
  return { products, orders, recipes, ingredients };
}

/** Engenharia de cardápio dos últimos `days` dias (até hoje, dias de Brasília). */
export async function menuEngineeringFor(businessId: string, days: number, now = new Date()) {
  const { products, orders, recipes, ingredients } = await storeData(businessId);
  return menuEngineering(
    products,
    orders,
    recipes,
    ingredients,
    saoPauloDay(new Date(now.getTime() - (days - 1) * DAY)),
    saoPauloDay(now)
  );
}

/** Previsão dos próximos 7 dias (a partir de amanhã) e lista de compras pelas fichas técnicas. */
export async function demandForecastFor(businessId: string, now = new Date()) {
  const { orders, recipes, ingredients } = await storeData(businessId);
  return demandForecast({ orders, recipes, ingredients, start: saoPauloDay(new Date(now.getTime() + DAY)) });
}
