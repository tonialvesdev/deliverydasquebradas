import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { Courier } from '../../types';

/**
 * Entregadores da loja, buscados uma vez e divididos entre todas as comandas do PDV (cada cartão tem o capacete
 * para escolher o entregador). `reload` busca de novo ao abrir a lista, para pegar um cadastro recém-feito.
 */
let shared: Promise<Courier[]> | null = null;

export function useCouriers() {
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const load = (fresh = false) => {
    if (fresh || !shared) shared = api.couriers().catch(() => []);
    void shared.then(setCouriers);
  };
  useEffect(() => {
    load();
  }, []);
  return { couriers, reload: () => load(true) };
}
