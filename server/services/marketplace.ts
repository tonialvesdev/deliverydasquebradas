import type { Business, Coupon, StorefrontDelivery, StorefrontOrder, StorefrontSettings } from '../../src/types';
import {
  categoryFromSegment,
  commissionFor,
  DEFAULT_MARKETPLACE_CONFIG,
  dishMatches,
  isMarketplaceCategory,
  type MarketplaceConfig,
  type MarketplaceDish,
  type MarketplaceStore
} from '../../src/utils/marketplace';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { describeCoupon } from '../../src/utils/coupons';
import { readCollection, readCollectionBy } from '../database/repository';
import { liveCatalog, matchingZone, resolvePublicStore } from '../routes/storefront';
import { publicImageUrl } from './imagensPublicas';

const CONFIG_COLLECTION = 'marketplace-config';
const REVIEW_DAYS = 180;
const CACHE_MS = 30_000;

export async function marketplaceConfig(): Promise<MarketplaceConfig> {
  const [saved] = await readCollection<MarketplaceConfig>(CONFIG_COLLECTION);
  return saved ? { ...DEFAULT_MARKETPLACE_CONFIG, ...saved } : DEFAULT_MARKETPLACE_CONFIG;
}

export const MARKETPLACE_CONFIG_COLLECTION = CONFIG_COLLECTION;

function distanceKm(first: [number, number], second: [number, number]) {
  const radians = (value: number) => (value * Math.PI) / 180;
  const deltaLatitude = radians(second[0] - first[0]);
  const deltaLongitude = radians(second[1] - first[1]);
  const value =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(radians(first[0])) * Math.cos(radians(second[0])) * Math.sin(deltaLongitude / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

/** O que não depende do endereço do cliente: lido de todas as lojas e guardado por 30 segundos. */
type StoreBase = {
  store: Omit<MarketplaceStore, 'deliveryFee' | 'deliversHere' | 'distanceKm' | 'featured'>;
  businessId: string;
  delivers: boolean;
  defaultFee: number;
  delivery?: StorefrontDelivery;
};

let cache: { at: number; bases: StoreBase[] } | null = null;

/** Esquece a lista guardada (depois de a loja mudar algo do app). */
export function clearMarketplaceCache() {
  cache = null;
}

/** Média das avaliações dos pedidos dos últimos 180 dias. */
export function ratingOf(orders: Pick<StorefrontOrder, 'review'>[], now = new Date()) {
  const since = now.getTime() - REVIEW_DAYS * 86_400_000;
  const notes = orders
    .map((order) => order.review)
    .filter((review): review is NonNullable<typeof review> => Boolean(review) && Date.parse(review!.createdAt) >= since)
    .map((review) => review.rating);
  return {
    rating: notes.length ? Math.round((notes.reduce((sum, note) => sum + note, 0) / notes.length) * 10) / 10 : null,
    ratingCount: notes.length
  };
}

async function storeBase(business: Business, saved: StorefrontSettings | undefined): Promise<StoreBase | null> {
  if (saved?.marketplace?.listed === false) return null;
  const resolved = await resolvePublicStore(saved?.slug ?? '');
  if (!resolved || !resolved.settings.enabled || resolved.business.id !== business.id) return null;
  const { settings, opening } = resolved;
  const slug = settings.slug;
  const [deliveries, orders, coupons, catalog] = await Promise.all([
    readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
    readCollectionBy<Coupon>('coupons', 'businessId', business.id),
    liveCatalog(business.id)
  ]);
  const delivery = deliveries[0];
  const activeZones = delivery?.zones.filter((zone) => zone.active) ?? [];
  const delivers = settings.deliveryEnabled && activeZones.length > 0;
  const today = saoPauloDay(new Date());
  const welcome = coupons.find(
    (coupon) =>
      coupon.active && coupon.firstOrderOnly && coupon.maxUses === undefined && (!coupon.expiresOn || coupon.expiresOn >= today)
  );
  const category = isMarketplaceCategory(settings.marketplace?.category)
    ? settings.marketplace!.category
    : categoryFromSegment(business.segment);
  const logo = settings.appearance?.logo;
  const cover = settings.appearance?.cover;
  return {
    businessId: business.id,
    delivers,
    defaultFee: delivers ? Math.min(...activeZones.map((zone) => zone.fee)) : settings.defaultDeliveryFee,
    delivery,
    store: {
      slug,
      name: business.name,
      category,
      description: (business.description ?? '').slice(0, 160),
      ...(logo ? { logo: publicImageUrl(slug, 'logo', 'loja', logo) } : {}),
      ...(cover ? { cover: publicImageUrl(slug, 'capa', 'loja', cover) } : {}),
      city: business.city,
      ...(delivery?.address?.neighborhood ? { neighborhood: delivery.address.neighborhood } : {}),
      open: settings.acceptingOrders,
      schedulable: !settings.acceptingOrders && resolved.orderable && Boolean(settings.scheduling?.enabled),
      ...(opening.text ? { openingText: opening.text } : {}),
      etaMinutes: settings.estimatedDeliveryMinutes,
      minimumOrder: settings.minimumOrder,
      pickup: settings.pickupEnabled,
      ...ratingOf(orders),
      ...(welcome ? { coupon: describeCoupon(welcome) } : {}),
      promo: catalog.some((product) => Boolean(product.promotion))
    }
  };
}

async function allBases(): Promise<StoreBase[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.bases;
  const [businesses, settings] = await Promise.all([
    readCollection<Business>('businesses'),
    readCollection<StorefrontSettings>('storefront-settings')
  ]);
  const bySettings = new Map(settings.map((item) => [item.businessId, item]));
  // Só entra quem já salvou os ajustes do cardápio (tem endereço próprio): conta recém-criada não aparece vazia.
  const bases = (
    await Promise.all(
      businesses
        .filter((business) => bySettings.has(business.id))
        .map((business) => storeBase(business, bySettings.get(business.id)).catch(() => null))
    )
  ).filter((base): base is StoreBase => base !== null);
  cache = { at: Date.now(), bases };
  return bases;
}

/** Lojas do app, com taxa, distância e "entrega aqui?" calculados para o ponto do cliente (se houver). */
export async function marketplaceStores(point?: [number, number]): Promise<MarketplaceStore[]> {
  const [bases, config] = await Promise.all([allBases(), marketplaceConfig()]);
  return bases
    .filter((base) => !config.hidden.includes(base.store.slug))
    .map((base) => {
      const zone = point && base.delivers ? matchingZone(base.delivery!.zones, point) : undefined;
      const center = base.delivery?.address?.center;
      const deliversHere = point ? (base.delivers ? Boolean(zone) : false) : null;
      return {
        ...base.store,
        deliveryFee: !base.delivers ? null : zone ? zone.fee : base.defaultFee,
        minimumOrder: zone?.minimumOrder || base.store.minimumOrder,
        deliversHere,
        ...(point && center ? { distanceKm: Math.round(distanceKm(point, center) * 10) / 10 } : {}),
        featured: config.featured.includes(base.store.slug)
      };
    });
}

/** Pratos de todas as lojas do app que batem com a busca (até 30). */
export async function marketplaceDishes(query: string): Promise<MarketplaceDish[]> {
  if (query.trim().length < 2) return [];
  const [bases, config] = await Promise.all([allBases(), marketplaceConfig()]);
  const found: MarketplaceDish[] = [];
  for (const base of bases) {
    if (config.hidden.includes(base.store.slug)) continue;
    const catalog = await liveCatalog(base.businessId);
    for (const product of catalog) {
      if (!product.available || product.soldOut || !dishMatches(product.name, query)) continue;
      found.push({
        slug: base.store.slug,
        storeName: base.store.name,
        storeOpen: base.store.open,
        productId: product.id,
        name: product.name,
        price: product.price,
        ...(product.image ? { image: publicImageUrl(base.store.slug, 'produto', product.id, product.image) } : {})
      });
      if (found.length >= 30) return found;
    }
  }
  return found;
}

/** Pedidos que vieram pelo app no período, por loja, com a comissão de cada uma. */
export async function marketplaceReport(days: number, now = new Date()) {
  const config = await marketplaceConfig();
  const since = now.getTime() - days * 86_400_000;
  const [orders, businesses] = await Promise.all([
    readCollection<StorefrontOrder>('storefront-orders'),
    readCollection<Business>('businesses')
  ]);
  const names = new Map(businesses.map((business) => [business.id, business.name]));
  const rows = new Map<string, { businessId: string; name: string; orders: number; sales: number; commission: number }>();
  for (const order of orders) {
    if (!order.marketplace || order.status === 'cancelled' || Date.parse(order.createdAt) < since) continue;
    const row = rows.get(order.businessId) ?? {
      businessId: order.businessId,
      name: names.get(order.businessId) ?? 'Loja removida',
      orders: 0,
      sales: 0,
      commission: 0
    };
    row.orders += 1;
    row.sales += order.total;
    row.commission += commissionFor(order.subtotal, order.discount, config.commissionPercent);
    rows.set(order.businessId, row);
  }
  const stores = [...rows.values()]
    .map((row) => ({ ...row, sales: Math.round(row.sales * 100) / 100, commission: Math.round(row.commission * 100) / 100 }))
    .sort((a, b) => b.sales - a.sales);
  return {
    days,
    commissionPercent: config.commissionPercent,
    orders: stores.reduce((sum, row) => sum + row.orders, 0),
    sales: Math.round(stores.reduce((sum, row) => sum + row.sales, 0) * 100) / 100,
    commission: Math.round(stores.reduce((sum, row) => sum + row.commission, 0) * 100) / 100,
    stores
  };
}
