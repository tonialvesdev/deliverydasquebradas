import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { StorefrontSettings } from '../../types';
import {
  loadMenuCatalog,
  loadMenuCategories,
  menuCatalogStorageKey,
  menuCategoriesStorageKey,
  saveMenuCatalog,
  saveMenuCategories,
  type MenuCatalogCategory,
  type MenuCatalogProduct
} from '../../services/menuCatalog';

/**
 * Cardápio usado para montar pedidos no PDV e o endereço público da loja.
 * Abre com a cópia deste navegador e passa a seguir o servidor assim que ele responde.
 */
export function usePdvCatalog(businessId: string) {
  const [products, setProducts] = useState<MenuCatalogProduct[]>(() => loadMenuCatalog(businessId));
  const [storefrontSlug, setStorefrontSlug] = useState('');
  /**
   * O que vale para a loja inteira e fica no servidor: o aceite automático e as mesas com QR Code.
   * Null até o servidor responder (sem internet, o PDV segue com o que guardou neste computador).
   */
  const [storeSettings, setStoreSettings] = useState<{
    autoAccept: boolean;
    tables: number;
    prepTimes?: StorefrontSettings['prepTimes'];
  } | null>(null);
  // Ordem, pausa, horário e canal de cada categoria: a cópia local vale até o servidor responder
  // (e sem internet), para o PDV nunca mostrar categoria pausada.
  const [categories, setCategories] = useState<MenuCatalogCategory[]>(() => loadMenuCategories(businessId));

  const refreshCatalog = useCallback(() => {
    setProducts(loadMenuCatalog(businessId));
    setCategories(loadMenuCategories(businessId));
  }, [businessId]);

  // O cardápio editado em outra aba chega pelo evento de armazenamento.
  useEffect(() => {
    const syncCatalog = (event: StorageEvent) => {
      if (event.key === menuCatalogStorageKey(businessId) || event.key === menuCategoriesStorageKey(businessId))
        refreshCatalog();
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
        setStoreSettings({
          autoAccept: Boolean(settings.autoAcceptOrders),
          tables: settings.tableOrdering?.enabled ? (settings.tableOrdering.tables ?? 0) : 0,
          prepTimes: settings.prepTimes
        });
        setCategories(remoteCategories ?? []);
        saveMenuCategories(businessId, remoteCategories ?? []);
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

  return { products, categories, storefrontSlug, storeSettings, refreshCatalog };
}
