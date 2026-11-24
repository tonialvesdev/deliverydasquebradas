import type { MenuProduct, StorefrontOrderItem } from '../types';

/**
 * Comanda por setor (opcional; o padrão continua sendo uma comanda só). Cada setor (Cozinha, Bar…) recebe uma via
 * só com os itens das categorias dele. Item de categoria sem setor vai para o primeiro setor da lista.
 */

export interface PrintSector {
  id: string;
  name: string;
  /** Nomes das categorias do cardápio que saem neste setor. */
  categories: string[];
}

export const MAX_SECTORS = 6;

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export function sanitizeSectors(value: unknown): PrintSector[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const sectors: PrintSector[] = [];
  for (const raw of value.slice(0, MAX_SECTORS)) {
    if (!raw || typeof raw !== 'object') continue;
    const input = raw as Record<string, unknown>;
    const name = clip(input.name, 30);
    if (!name) continue;
    let id = clip(input.id, 40).replace(/[^a-z0-9-]/gi, '') || name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    const categories = Array.isArray(input.categories)
      ? [...new Set(input.categories.map((item) => clip(item, 80)).filter(Boolean))].slice(0, 100)
      : [];
    sectors.push({ id, name, categories });
  }
  return sectors;
}

/** Setor de cada item do pedido (pelo produto → categoria). */
export function sectorOfItem(
  item: Pick<StorefrontOrderItem, 'productId'>,
  sectors: PrintSector[],
  categoryOf: Map<string, string>
) {
  const category = categoryOf.get(item.productId);
  return sectors.find((sector) => category && sector.categories.includes(category)) ?? sectors[0];
}

export const categoryMap = (products: Pick<MenuProduct, 'id' | 'category'>[]) =>
  new Map(products.map((product) => [product.id, product.category]));

/** Setores que têm algum item neste pedido, na ordem da lista. */
export function sectorsInOrder(items: StorefrontOrderItem[], sectors: PrintSector[], categoryOf: Map<string, string>) {
  const used = new Set(items.map((item) => sectorOfItem(item, sectors, categoryOf)?.id));
  return sectors.filter((sector) => used.has(sector.id));
}

export function itemsOfSector(
  items: StorefrontOrderItem[],
  sectorId: string,
  sectors: PrintSector[],
  categoryOf: Map<string, string>
) {
  return items.filter((item) => sectorOfItem(item, sectors, categoryOf)?.id === sectorId);
}
