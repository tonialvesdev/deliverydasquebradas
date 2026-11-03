import { randomUUID } from 'node:crypto';
import type { MenuCategory, MenuProduct } from '../../src/types';
import { completeCategories, sanitizeCategories } from '../../src/utils/cardapio';
import { mutateCollection, readCollectionBy } from '../database/repository';

/** Uma lista por loja: a ordem da lista é a ordem das categorias no cardápio. */
type StoredMenuCategories = { id: string; businessId: string; categories: MenuCategory[]; updatedAt: string };

export const MENU_CATEGORIES = 'menu-categories';

/**
 * Id de uma categoria que só existe nos produtos (ainda não salva): fixo pelo nome, para duas leituras
 * seguidas darem o mesmo id (senão o registro de atividades veria "nova" e "removida" a cada salvamento).
 */
const derivedId = (name: string) => `categoria:${name.trim().toLocaleLowerCase('pt-BR')}`.slice(0, 100);

/** Categorias da loja, completadas com as que só existem nos produtos (cardápio antigo ou importado). */
export async function menuCategories(businessId: string, products: Pick<MenuProduct, 'category'>[]) {
  const [saved] = await readCollectionBy<StoredMenuCategories>(MENU_CATEGORIES, 'businessId', businessId);
  return completeCategories(saved?.categories ?? [], products, businessId, derivedId);
}

export async function saveMenuCategories(businessId: string, raw: unknown, products: Pick<MenuProduct, 'category'>[]) {
  const categories = completeCategories(
    sanitizeCategories(raw, businessId, randomUUID),
    products,
    businessId,
    derivedId
  );
  const record: StoredMenuCategories = { id: businessId, businessId, categories, updatedAt: new Date().toISOString() };
  await mutateCollection<StoredMenuCategories, undefined>(MENU_CATEGORIES, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), record],
    result: undefined
  }));
  return categories;
}
