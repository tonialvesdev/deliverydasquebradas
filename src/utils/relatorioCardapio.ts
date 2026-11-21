import type { MenuProduct, StorefrontOrder } from '../types';

/**
 * Relatório do cardápio: quantas vezes cada produto foi aberto e adicionado no cardápio digital, quantas vezes
 * saiu nos pedidos e o que isso sugere ("muita gente abre e pouca gente pede": rever foto, preço ou descrição).
 * Também escolhe os "Mais pedidos" do topo do cardápio.
 */

/** Contagem de um dia: aberturas e adições ao carrinho por produto. */
export type MenuStatsDay = {
  id: string;
  businessId: string;
  /** Dia em São Paulo (AAAA-MM-DD). */
  day: string;
  views: Record<string, number>;
  adds: Record<string, number>;
};

export type MenuReportTag = 'campeao' | 'abre-e-nao-pede' | 'ninguem-abre' | 'sem-dados';

export type MenuReportRow = {
  productId: string;
  name: string;
  category: string;
  views: number;
  adds: number;
  /** Pedidos em que o produto apareceu e unidades vendidas. */
  orders: number;
  quantity: number;
  revenue: number;
  /** Pedidos ÷ aberturas (0 a 1), quando houve aberturas. */
  conversion?: number;
  tag?: MenuReportTag;
};

/** Dia em São Paulo, no formato AAAA-MM-DD. */
export const saoPauloDay = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(date);

/** Pedidos que contam: não cancelados, com o total já definido. */
const counted = (order: StorefrontOrder) => order.status !== 'cancelled' && !order.totalPending;

export function computeMenuReport(
  products: Pick<MenuProduct, 'id' | 'name' | 'category'>[],
  stats: Pick<MenuStatsDay, 'views' | 'adds'>[],
  orders: Pick<StorefrontOrder, 'items' | 'status' | 'totalPending'>[]
): MenuReportRow[] {
  const rows = new Map<string, MenuReportRow>(
    products.map((product) => [
      product.id,
      {
        productId: product.id,
        name: product.name,
        category: product.category,
        views: 0,
        adds: 0,
        orders: 0,
        quantity: 0,
        revenue: 0
      }
    ])
  );
  for (const day of stats) {
    for (const [id, count] of Object.entries(day.views ?? {})) {
      const row = rows.get(id);
      if (row) row.views += count;
    }
    for (const [id, count] of Object.entries(day.adds ?? {})) {
      const row = rows.get(id);
      if (row) row.adds += count;
    }
  }
  for (const order of orders) {
    if (!counted(order as StorefrontOrder)) continue;
    const seen = new Set<string>();
    for (const item of order.items) {
      const row = rows.get(item.productId);
      if (!row) continue;
      row.quantity += item.quantity;
      row.revenue = Math.round((row.revenue + item.total) * 100) / 100;
      if (!seen.has(item.productId)) {
        row.orders += 1;
        seen.add(item.productId);
      }
    }
  }
  const list = [...rows.values()];
  const totalViews = list.reduce((sum, row) => sum + row.views, 0);
  const topRevenue = [...list].sort((a, b) => b.revenue - a.revenue).slice(0, 3);
  for (const row of list) {
    if (row.views > 0) row.conversion = Math.min(1, row.orders / row.views);
    if (!totalViews && !row.orders) row.tag = 'sem-dados';
    else if (row.revenue > 0 && topRevenue.includes(row)) row.tag = 'campeao';
    else if (row.views >= 10 && (row.conversion ?? 0) < 0.1) row.tag = 'abre-e-nao-pede';
    else if (totalViews >= 30 && row.views === 0) row.tag = 'ninguem-abre';
  }
  return list.sort((a, b) => b.revenue - a.revenue || b.views - a.views || a.name.localeCompare(b.name, 'pt-BR'));
}

/**
 * "Mais pedidos" do topo do cardápio: os produtos que mais saíram (em unidades) entre os que estão à venda.
 * Com menos de 3 produtos vendidos no período, não mostra nada (pouco dado vira destaque estranho).
 */
export function bestSellers(
  orders: Pick<StorefrontOrder, 'items' | 'status' | 'totalPending'>[],
  availableIds: string[],
  limit = 6
) {
  const quantity = new Map<string, number>();
  for (const order of orders) {
    if (!counted(order as StorefrontOrder)) continue;
    for (const item of order.items)
      if (availableIds.includes(item.productId))
        quantity.set(item.productId, (quantity.get(item.productId) ?? 0) + item.quantity);
  }
  const ranked = [...quantity.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return ranked.length >= 3 ? ranked.slice(0, limit) : [];
}
