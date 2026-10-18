import type { MenuProduct } from '../types';

export type MenuCatalogProduct = Omit<MenuProduct, 'businessId'> & { businessId?: string };

export const DEFAULT_MENU_PRODUCTS: MenuCatalogProduct[] = [
  { id: 'frango-catupiry', name: 'Frango C/Catupiry', description: '', category: 'Pizzas tradicionais', price: 46.9, available: true },
  { id: 'combo-casal', name: 'Combo casal', description: 'Pizza média, bebida e acompanhamento', category: 'Combos', price: 74.9, available: true },
  { id: 'pizza-calabresa', name: 'Pizza Calabresa', description: 'Calabresa, cebola e azeitonas', category: 'Pizzas tradicionais', price: 49.9, available: true },
  { id: 'frango-especial', name: 'Frango especial', description: 'Frango, catupiry e milho', category: 'Pizzas especiais', price: 59.9, available: true },
  { id: 'suco-natural', name: 'Suco natural', description: 'Laranja, limão ou maracujá', category: 'Bebidas', price: 11.9, available: false }
];

export const menuCatalogStorageKey = (businessId: string) => `maispedido:menu-products:${businessId}`;

export function loadMenuCatalog(businessId: string): MenuCatalogProduct[] {
  try {
    const saved = window.localStorage.getItem(menuCatalogStorageKey(businessId));
    if (!saved) return DEFAULT_MENU_PRODUCTS;
    const parsed = JSON.parse(saved) as MenuCatalogProduct[];
    return Array.isArray(parsed) ? parsed : DEFAULT_MENU_PRODUCTS;
  } catch {
    return DEFAULT_MENU_PRODUCTS;
  }
}

export function saveMenuCatalog(businessId: string, products: MenuCatalogProduct[]) {
  window.localStorage.setItem(menuCatalogStorageKey(businessId), JSON.stringify(products));
}

export function menuProductSymbol(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'IT';
}

export function menuProductTone(id: string) {
  return [...id].reduce((total, character) => total + character.charCodeAt(0), 0) % 4;
}
