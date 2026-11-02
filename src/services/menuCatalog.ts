import type { MenuProduct } from '../types';

export type MenuCatalogProduct = Omit<MenuProduct, 'businessId'> & { businessId?: string };

export const menuCatalogStorageKey = (businessId: string) => `maispedido:menu-products:${businessId}`;

export function loadMenuCatalog(businessId: string): MenuCatalogProduct[] {
  try {
    const saved = window.localStorage.getItem(menuCatalogStorageKey(businessId));
    if (!saved) return [];
    const parsed = JSON.parse(saved) as MenuCatalogProduct[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Cópia local do cardápio, só para abrir rápido: a fonte é o servidor. Nunca lança erro.
 * As fotos podem passar do limite do navegador (~5 MB); nesse caso a cópia é
 * guardada sem elas, e as fotos voltam do servidor na próxima abertura.
 */
export function saveMenuCatalog(businessId: string, products: MenuCatalogProduct[]) {
  const key = menuCatalogStorageKey(businessId);
  try {
    window.localStorage.setItem(key, JSON.stringify(products));
  } catch {
    try {
      window.localStorage.setItem(key, JSON.stringify(products.map(({ image: _image, ...product }) => product)));
    } catch {
      /* armazenamento indisponível: o cardápio continua vindo do servidor */
    }
  }
}

export function menuProductSymbol(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'IT'
  );
}

export function menuProductTone(id: string) {
  return [...id].reduce((total, character) => total + character.charCodeAt(0), 0) % 4;
}
