import type { StorefrontOrder } from '../types';

/**
 * Plataforma de onde veio cada venda, para o CRM e os gráficos de "quanto vendeu em cada lugar".
 * - iFood e 99Food: não viram comanda. Entram como venda de plataforma (PlatformSale): o iFood pela
 *   integração, sozinho; o 99Food (e o iFood sem integração) lançado à mão no CRM.
 * - Instagram / Facebook: pedido do cardápio digital de quem chegou pela rede social. Só é gravado
 *   quando o plano da loja tem o Pixel da Meta; sem ele, o pedido fica como "Cardápio digital".
 */
export type SalesChannel = 'instagram' | 'facebook' | 'site' | 'whatsapp' | 'pdv' | 'ifood' | '99food';
export type Marketplace = 'ifood' | '99food';
export type SocialNetwork = 'instagram' | 'facebook';

/** Ordem fixa (a posição segue a plataforma, nunca o ranking). */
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

/**
 * Venda do iFood ou do 99Food: só alimenta o CRM (não aparece no PDV, cozinha, impressora nem caixa).
 * Da integração do iFood, um registro por pedido; lançada à mão, o total de um dia (vários pedidos).
 */
export interface PlatformSale {
  id: string;
  businessId: string;
  platform: Marketplace;
  /** Pedido do iFood (ifood:<id>): não grava o mesmo pedido duas vezes. */
  externalId?: string;
  /** Quantos pedidos este registro soma. */
  orders: number;
  total: number;
  /** Quando a venda aconteceu. */
  soldAt: string;
  status: 'ok' | 'cancelled';
  from: 'integration' | 'manual';
  customerName?: string;
  createdAt: string;
}

type ChannelFields = Pick<StorefrontOrder, 'source' | 'socialOrigin'>;

export function salesChannel(order: ChannelFields): SalesChannel {
  if (order.source === 'ifood') return 'ifood';
  if (order.socialOrigin) return order.socialOrigin;
  return order.source ?? 'site';
}

/** Pedidos que contam como venda: sem cancelados e sem valor a confirmar. */
export const countsAsSale = (order: Pick<StorefrontOrder, 'status' | 'totalPending'>) =>
  order.status !== 'cancelled' && !order.totalPending;

export type ChannelSales = { channel: SalesChannel; orders: number; revenue: number };

/** Quanto cada plataforma vendeu desde `since` (só as que venderam, na ordem fixa). */
export function salesByChannel(
  orders: StorefrontOrder[],
  since: number,
  platformSales: PlatformSale[] = []
): ChannelSales[] {
  const totals = new Map<SalesChannel, ChannelSales>();
  const add = (channel: SalesChannel, count: number, value: number) => {
    const current = totals.get(channel) ?? { channel, orders: 0, revenue: 0 };
    current.orders += count;
    current.revenue = Math.round((current.revenue + value) * 100) / 100;
    totals.set(channel, current);
  };
  for (const order of orders) {
    if (countsAsSale(order) && Date.parse(order.createdAt) >= since) add(salesChannel(order), 1, order.total);
  }
  for (const sale of platformSales) {
    if (sale.status === 'ok' && Date.parse(sale.soldAt) >= since) add(sale.platform, sale.orders, sale.total);
  }
  return SALES_CHANNELS.flatMap((channel) => totals.get(channel) ?? []);
}

export const isMarketplace = (value: unknown): value is Marketplace => value === 'ifood' || value === '99food';
export const isSocialNetwork = (value: unknown): value is SocialNetwork =>
  value === 'instagram' || value === 'facebook';
