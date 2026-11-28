import type { StorefrontOrder } from '../types';

/**
 * Plataforma de onde veio cada venda, para o CRM e os gráficos de "quanto vendeu em cada lugar".
 * - iFood: pela integração (source 'ifood') ou lançado à mão no PDV.
 * - 99Food: lançado no PDV (ainda sem integração automática).
 * - Instagram / Facebook: pedido do cardápio digital de quem chegou pela rede social. Só é gravado
 *   quando o plano da loja tem o Pixel da Meta; sem ele, o pedido fica como "Cardápio digital".
 */
export type SalesChannel = 'instagram' | 'facebook' | 'site' | 'whatsapp' | 'pdv' | 'ifood' | '99food';
export type Marketplace = 'ifood' | '99food';
export type SocialNetwork = 'instagram' | 'facebook';

/** Ordem fixa (a cor e a posição seguem a plataforma, nunca o ranking). */
export const SALES_CHANNELS: SalesChannel[] = ['instagram', 'facebook', 'site', 'whatsapp', 'pdv', 'ifood', '99food'];

export const SALES_CHANNEL_LABEL: Record<SalesChannel, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  site: 'Cardápio digital',
  whatsapp: 'WhatsApp',
  pdv: 'Balcão e telefone',
  ifood: 'iFood',
  '99food': '99Food'
};

export const SOCIAL_CHANNELS: SalesChannel[] = ['instagram', 'facebook'];

type ChannelFields = Pick<StorefrontOrder, 'source' | 'marketplace' | 'socialOrigin'>;

export function salesChannel(order: ChannelFields): SalesChannel {
  if (order.source === 'ifood') return 'ifood';
  if (order.marketplace) return order.marketplace;
  if (order.socialOrigin) return order.socialOrigin;
  return order.source ?? 'site';
}

/** Pedidos que contam como venda: sem cancelados e sem valor a confirmar. */
export const countsAsSale = (order: Pick<StorefrontOrder, 'status' | 'totalPending'>) =>
  order.status !== 'cancelled' && !order.totalPending;

export type ChannelSales = { channel: SalesChannel; orders: number; revenue: number };

/** Quanto cada plataforma vendeu desde `since` (só as que venderam, na ordem fixa). */
export function salesByChannel(orders: StorefrontOrder[], since: number): ChannelSales[] {
  const totals = new Map<SalesChannel, ChannelSales>();
  for (const order of orders) {
    if (!countsAsSale(order) || Date.parse(order.createdAt) < since) continue;
    const channel = salesChannel(order);
    const current = totals.get(channel) ?? { channel, orders: 0, revenue: 0 };
    current.orders += 1;
    current.revenue = Math.round((current.revenue + order.total) * 100) / 100;
    totals.set(channel, current);
  }
  return SALES_CHANNELS.flatMap((channel) => totals.get(channel) ?? []);
}

export const isMarketplace = (value: unknown): value is Marketplace => value === 'ifood' || value === '99food';
export const isSocialNetwork = (value: unknown): value is SocialNetwork =>
  value === 'instagram' || value === 'facebook';
