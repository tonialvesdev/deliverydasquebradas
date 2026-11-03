import type { MenuCategory } from '../../types';
import type { MenuCatalogProduct } from '../../services/menuCatalog';

/**
 * Operações do gestor de cardápio sobre a lista de produtos e de categorias.
 * Funções puras: recebem as listas e devolvem as novas (a tela só grava o resultado).
 */

export type EditableCategory = Omit<MenuCategory, 'businessId'> & { businessId?: string };
export type MenuState = { products: MenuCatalogProduct[]; categories: EditableCategory[] };

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const same = (a: string, b: string) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

export const productsOf = (products: MenuCatalogProduct[], category: string) =>
  products.filter((product) => same(product.category, category));

/** Nome livre para uma cópia: "Pizzas (cópia)", "Pizzas (cópia 2)"… */
export function copyName(name: string, taken: string[]) {
  const base = `${name} (cópia)`;
  if (!taken.some((item) => same(item, base))) return base;
  let n = 2;
  while (taken.some((item) => same(item, `${name} (cópia ${n})`))) n += 1;
  return `${name} (cópia ${n})`;
}

/** Salva a categoria (nova ou editada). Renomear leva os produtos junto. */
export function saveCategory(state: MenuState, category: EditableCategory): MenuState | { error: string } {
  const name = category.name.trim();
  if (!name) return { error: 'Dê um nome para a categoria.' };
  if (state.categories.some((item) => item.id !== category.id && same(item.name, name)))
    return { error: `Já existe a categoria "${name}".` };
  const previous = state.categories.find((item) => item.id === category.id);
  const saved = { ...category, name };
  return {
    categories: previous
      ? state.categories.map((item) => (item.id === category.id ? saved : item))
      : [...state.categories, saved],
    products: previous
      ? state.products.map((product) =>
          same(product.category, previous.name) ? { ...product, category: name } : product
        )
      : state.products
  };
}

/** Exclui a categoria e os produtos dela. */
export function deleteCategory(state: MenuState, id: string): MenuState {
  const category = state.categories.find((item) => item.id === id);
  if (!category) return state;
  return {
    categories: state.categories.filter((item) => item.id !== id),
    products: state.products.filter((product) => !same(product.category, category.name))
  };
}

/** Duplica a categoria (logo abaixo dela) com cópias dos produtos. */
export function duplicateCategory(state: MenuState, id: string): MenuState {
  const index = state.categories.findIndex((item) => item.id === id);
  if (index < 0) return state;
  const original = state.categories[index];
  const name = copyName(
    original.name,
    state.categories.map((item) => item.name)
  );
  const copy = { ...original, id: newId(), name };
  return {
    categories: [...state.categories.slice(0, index + 1), copy, ...state.categories.slice(index + 1)],
    products: [
      ...state.products,
      ...productsOf(state.products, original.name).map((product) => ({ ...product, id: newId(), category: name }))
    ]
  };
}

/** Move o item `id` para a posição de `targetId` (arrastar e soltar), ou um passo para cima/baixo. */
export function moveInList<T extends { id: string }>(list: T[], id: string, target: string | 'up' | 'down'): T[] {
  const from = list.findIndex((item) => item.id === id);
  if (from < 0) return list;
  const to = target === 'up' ? from - 1 : target === 'down' ? from + 1 : list.findIndex((item) => item.id === target);
  if (to < 0 || to >= list.length || to === from) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Reordena um produto dentro da categoria dele. A lista de produtos é uma só (todas as
 * categorias juntas), então a troca é feita só entre os produtos da mesma categoria.
 */
export function moveProduct(
  products: MenuCatalogProduct[],
  id: string,
  target: string | 'up' | 'down'
): MenuCatalogProduct[] {
  const product = products.find((item) => item.id === id);
  if (!product) return products;
  const group = productsOf(products, product.category);
  const reordered = moveInList(group, id, target);
  if (reordered === group) return products;
  let next = 0;
  return products.map((item) => (same(item.category, product.category) ? reordered[next++] : item));
}

/** Duplica o produto logo abaixo dele. */
export function duplicateProduct(products: MenuCatalogProduct[], id: string): MenuCatalogProduct[] {
  const index = products.findIndex((item) => item.id === id);
  if (index < 0) return products;
  const original = products[index];
  const copy = {
    ...original,
    id: newId(),
    name: copyName(
      original.name,
      products.map((item) => item.name)
    )
  };
  return [...products.slice(0, index + 1), copy, ...products.slice(index + 1)];
}

/** Aplica a mesma mudança em vários produtos (edição em massa). */
export function updateProducts(
  products: MenuCatalogProduct[],
  ids: Set<string>,
  change: (product: MenuCatalogProduct) => MenuCatalogProduct
) {
  return products.map((product) => (ids.has(product.id) ? change(product) : product));
}

/** Move produtos para outra categoria (vão para o fim dela). */
export function moveToCategory(products: MenuCatalogProduct[], ids: Set<string>, category: string) {
  const moved = products.filter((product) => ids.has(product.id)).map((product) => ({ ...product, category }));
  return [...products.filter((product) => !ids.has(product.id)), ...moved];
}
