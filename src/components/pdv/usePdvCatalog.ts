import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { MenuCategory } from '../../types';
import {
  loadMenuCatalog,
  menuCatalogStorageKey,
  saveMenuCatalog,
  type MenuCatalogProduct
} from '../../services/menuCatalog';

/**
 * Cardápio usado para montar pedidos no PDV e o endereço público da loja.
 * Abre com a cópia deste navegador e passa a seguir o servidor assim que ele responde.
 */
export function usePdvCatalog(businessId: string) {
  const [products, setProducts] = useState<MenuCatalogProduct[]>(() => loadMenuCatalog(businessId));
  const [storefrontSlug, setStorefrontSlug] = useState('');
  // Ordem, pausa, horário e canal de cada categoria (até o servidor responder, vale a ordem dos produtos).
  const [categories, setCategories] = useState<MenuCategory[]>([]);

  const refreshCatalog = useCallback(() => setProducts(loadMenuCatalog(businessId)), [businessId]);

  // O cardápio editado em outra aba chega pelo evento de armazenamento.
  useEffect(() => {
    const syncCatalog = (event: StorageEvent) => {
      if (event.key === menuCatalogStorageKey(businessId)) refreshCatalog();
    };
    window.addEventListener('storage', syncCatalog);
    return () => window.removeEventListener('storage', syncCatalog);
  }, [businessId, refreshCatalog]);

  useEffect(() => {
    let active = true;
    const localProducts = loadMenuCatalog(businessId);
    api
      .storefrontAdmin()
      .then(async ({ products: remote, settings, categories: remoteCategories }) => {
        if (!active) return;
        setStorefrontSlug(settings.slug);
        setCategories(remoteCategories ?? []);
        if (remote.length) {
          setProducts(remote);
          saveMenuCatalog(businessId, remote);
          return;
        }
        // O PDV podia exibir seu catálogo local enquanto o cardápio público
        // permanecia vazio. Na primeira abertura, publica os mesmos itens para
        // que computador e celular passem a usar uma única fonte de dados.
        const published = await api.saveStorefrontCatalog(localProducts);
        if (!active) return;
        setProducts(published);
        saveMenuCatalog(businessId, published);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [businessId]);

  return { products, categories, storefrontSlug, refreshCatalog };
}
