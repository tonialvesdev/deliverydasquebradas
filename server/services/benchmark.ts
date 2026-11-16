import type { Business, StorefrontOrder, User } from '../../src/types';
import { compareWithPeers, storeMetrics, type Comparison, type StoreMetrics } from '../../src/utils/benchmark';
import { readCollection } from '../database/repository';
import { isDemoEmail } from './demoAccount';

/**
 * Comparação anônima entre as lojas deste servidor (regras em src/utils/benchmark.ts). Os números de todas as lojas
 * são calculados de uma vez e guardados por algumas horas: a conta lê todos os pedidos do servidor, e a mediana de um
 * mês não muda de minuto a minuto. A conta de demonstração não entra.
 */

const CACHE_MS = 6 * 3_600_000;
let cache: { at: number; stores: StoreMetrics[] } | null = null;

async function allStores(now: number) {
  if (cache && now - cache.at < CACHE_MS) return cache.stores;
  const [businesses, users, orders] = await Promise.all([
    readCollection<Business>('businesses'),
    readCollection<User>('users'),
    readCollection<StorefrontOrder>('storefront-orders')
  ]);
  const demoOwners = new Set(users.filter((user) => isDemoEmail(user.email ?? '')).map((user) => user.id));
  const byBusiness = new Map<string, StorefrontOrder[]>();
  for (const order of orders) byBusiness.set(order.businessId, [...(byBusiness.get(order.businessId) ?? []), order]);
  const stores = businesses
    .filter((business) => !demoOwners.has(business.userId))
    .map((business) =>
      storeMetrics(
        { businessId: business.id, segment: business.segment ?? '', state: business.state ?? '' },
        byBusiness.get(business.id) ?? [],
        now
      )
    );
  cache = { at: now, stores };
  return stores;
}

/**
 * A loja comparada com o grupo. Os números da própria loja são sempre recalculados na hora (a loja vê o resultado
 * do dia); só a base do grupo vem do cache.
 */
export async function benchmarkFor(
  business: Business,
  ownOrders: StorefrontOrder[],
  now = Date.now()
): Promise<{ own: StoreMetrics; comparison: Comparison | null }> {
  const own = storeMetrics(
    { businessId: business.id, segment: business.segment ?? '', state: business.state ?? '' },
    ownOrders,
    now
  );
  return { own, comparison: compareWithPeers(own, await allStores(now)) };
}

/** Para os testes. */
export const resetBenchmarkCache = () => {
  cache = null;
};
