/** Preferências e rascunhos do PDV guardados neste navegador (os pedidos em si ficam no servidor). */

export const storageKey = (businessId: string, name: string) => `deliverydq_pdv_${businessId}_${name}`;
export const draftKey = (businessId: string) => storageKey(businessId, 'current_draft');
/** Cópia local dos pedidos do servidor, só para abrir o painel rápido; o servidor é a fonte. */
export const ordersCacheKey = (businessId: string) => storageKey(businessId, 'orders_cache');
/** Versões antigas guardavam os pedidos do PDV só no navegador, nesta chave. */
export const legacyOrdersKey = (businessId: string) => storageKey(businessId, 'orders');

export function storedValue<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveStoredValue(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Armazenamento cheio ou bloqueado: o PDV segue funcionando sem persistir.
  }
}

export function removeStoredValue(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Armazenamento bloqueado: nada a remover.
  }
}
