import type { Business, Coupon, StorefrontDelivery, StorefrontOrder, StorefrontSettings, User } from '../../src/types';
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
import { comissaoDoPedido, percentualDaLoja, type RegraDeComissao } from '../../src/utils/comissao';
import { regrasDeComissao } from './comissao';
import { describeCoupon } from '../../src/utils/coupons';
import { readCollection, readCollectionBy } from '../database/repository';
import { coverageConfig, liveCatalog, resolvePublicStore } from '../routes/storefront';
import { coberturaDoPonto, distanciaKm, temCobertura, type ConfigCobertura } from '../../src/utils/coberturaEntrega';
import { publicImageUrl } from './imagensPublicas';

const CONFIG_COLLECTION = 'marketplace-config';
const REVIEW_DAYS = 180;
const CACHE_MS = 30_000;

export async function marketplaceConfig(): Promise<MarketplaceConfig> {
  const [saved] = await readCollection<MarketplaceConfig>(CONFIG_COLLECTION);
  return saved ? { ...DEFAULT_MARKETPLACE_CONFIG, ...saved } : DEFAULT_MARKETPLACE_CONFIG;
}

export const MARKETPLACE_CONFIG_COLLECTION = CONFIG_COLLECTION;

/** O que não depende do endereço do cliente: lido de todas as lojas e guardado por 30 segundos. */
type StoreBase = {
  store: Omit<MarketplaceStore, 'deliveryFee' | 'deliversHere' | 'distanceKm' | 'featured'>;
  businessId: string;
  delivers: boolean;
  defaultFee: number;
  delivery?: StorefrontDelivery;
  coverage: ConfigCobertura;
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
  const coverage = coverageConfig(settings, delivery);
  const delivers = settings.deliveryEnabled && temCobertura(coverage);
  // Taxa "a partir de": a menor entre as regiões e a do raio geral.
  const fees = [
    ...activeZones.map((zone) => zone.fee),
    ...((delivery?.maxRadiusKm ?? 0) > 0 ? [coverage.taxaPadrao] : [])
  ];
  const today = saoPauloDay(new Date());
  const welcome = coupons.find(
    (coupon) =>
      coupon.active &&
      coupon.firstOrderOnly &&
      coupon.maxUses === undefined &&
      (!coupon.expiresOn || coupon.expiresOn >= today)
  );
  const category = isMarketplaceCategory(settings.marketplace?.category)
    ? settings.marketplace!.category
    : categoryFromSegment(business.segment);
  const logo = settings.appearance?.logo;
  const cover = settings.appearance?.cover;
  const fotoDoCardapio = catalog.find((product) => product.available && !product.soldOut && product.image);
  return {
    businessId: business.id,
    delivers,
    defaultFee: delivers && fees.length ? Math.min(...fees) : settings.defaultDeliveryFee,
    delivery,
    coverage,
    store: {
      slug,
      name: business.name,
      category,
      description: (business.description ?? '').slice(0, 160),
      ...(logo ? { logo: publicImageUrl(slug, 'logo', 'loja', logo) } : {}),
      ...(cover ? { cover: publicImageUrl(slug, 'capa', 'loja', cover) } : {}),
      // Sem capa, a foto do primeiro prato com foto: o cartão grande do app nunca fica vazio.
      ...(!cover && fotoDoCardapio
        ? { cover: publicImageUrl(slug, 'produto', fotoDoCardapio.id, fotoDoCardapio.image!) }
        : {}),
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
      const cobertura = point && base.delivers ? coberturaDoPonto(base.coverage, point) : undefined;
      const center = base.delivery?.address?.center;
      const deliversHere = point ? Boolean(cobertura?.atende) : null;
      return {
        ...base.store,
        deliveryFee: !base.delivers ? null : cobertura?.atende ? cobertura.taxa : base.defaultFee,
        minimumOrder: cobertura?.atende ? cobertura.minimo : base.store.minimumOrder,
        deliversHere,
        ...(point && center ? { distanceKm: Math.round(distanciaKm(point, center) * 10) / 10 } : {}),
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
  const [config, regras] = await Promise.all([marketplaceConfig(), regrasDeComissao()]);
  const since = now.getTime() - days * 86_400_000;
  const [orders, businesses] = await Promise.all([
    readCollection<StorefrontOrder>('storefront-orders'),
    readCollection<Business>('businesses')
  ]);
  const names = new Map(businesses.map((business) => [business.id, business.name]));
  const rows = new Map<
    string,
    { businessId: string; name: string; orders: number; sales: number; commission: number }
  >();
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
    row.commission += comissaoDoPedido(order, config.commissionPercent, regras.get(order.businessId));
    rows.set(order.businessId, row);
  }
  const stores = [...rows.values()]
    .map((row) => ({
      ...row,
      sales: Math.round(row.sales * 100) / 100,
      commission: Math.round(row.commission * 100) / 100
    }))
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

/* ---------- Central DDQ: o marketplace em números (modelo de comissão) ---------- */

const DIA_MS = 86_400_000;
const centavos = (valor: number) => Math.round(valor * 100) / 100;

type NumerosDoApp = { pedidos: number; vendas: number; comissao: number };
const somar = (lista: StorefrontOrder[], percentual: number, regras: Map<string, RegraDeComissao>): NumerosDoApp => ({
  pedidos: lista.length,
  vendas: centavos(lista.reduce((soma, pedido) => soma + pedido.total, 0)),
  comissao: centavos(
    lista.reduce((soma, pedido) => soma + comissaoDoPedido(pedido, percentual, regras.get(pedido.businessId)), 0)
  )
});

/** Pedidos que vieram pelo app (contam para a comissão), sem os cancelados. */
async function pedidosDoApp() {
  return (await readCollection<StorefrontOrder>('storefront-orders')).filter(
    (pedido) => pedido.marketplace && pedido.status !== 'cancelled'
  );
}

/** Lojas com o cardápio salvo, se aparecem no app e se estão recebendo pedidos agora. */
async function lojasComAjustes() {
  const [negocios, ajustes, usuarios] = await Promise.all([
    readCollection<Business>('businesses'),
    readCollection<StorefrontSettings>('storefront-settings'),
    readCollection<User>('users')
  ]);
  const porLoja = new Map(ajustes.map((item) => [item.businessId, item]));
  const porUsuario = new Map(usuarios.map((item) => [item.id, item]));
  return negocios.map((negocio) => {
    const ajuste = porLoja.get(negocio.id);
    const dono = porUsuario.get(negocio.userId);
    return {
      negocio,
      dono,
      slug: ajuste?.slug,
      noApp: Boolean(ajuste?.enabled) && ajuste?.marketplace?.listed !== false,
      aberta: Boolean(ajuste?.enabled && ajuste.acceptingOrders)
    };
  });
}

/** Visão geral da Central: pedidos e comissão do app, lojas e a fila da rede de entregadores. */
export async function visaoGeralDoMarketplace(entregadores: { situacao: string }[], agora = new Date()) {
  const [config, pedidos, lojas, regras] = await Promise.all([
    marketplaceConfig(),
    pedidosDoApp(),
    lojasComAjustes(),
    regrasDeComissao()
  ]);
  const percentual = config.commissionPercent;
  const hoje = saoPauloDay(agora);
  const desde = (dias: number) =>
    pedidos.filter((pedido) => agora.getTime() - Date.parse(pedido.createdAt) < dias * DIA_MS);
  const ultimos7 = desde(7);
  const comPedidoNaSemana = new Set(ultimos7.map((pedido) => pedido.businessId));
  const serie = Array.from({ length: 14 }, (_, indice) => {
    const dia = saoPauloDay(new Date(agora.getTime() - (13 - indice) * DIA_MS));
    const doDia = pedidos.filter((pedido) => saoPauloDay(pedido.createdAt) === dia);
    return { dia, ...somar(doDia, percentual, regras) };
  });
  const noApp = lojas.filter((loja) => loja.noApp);
  return {
    comissaoPercentual: percentual,
    hoje: somar(
      pedidos.filter((pedido) => saoPauloDay(pedido.createdAt) === hoje),
      percentual,
      regras
    ),
    semana: somar(ultimos7, percentual, regras),
    mes: somar(desde(30), percentual, regras),
    serie,
    lojas: {
      cadastradas: lojas.length,
      noApp: noApp.length,
      abertasAgora: noApp.filter((loja) => loja.aberta).length,
      semPedidoNaSemana: noApp.filter((loja) => !comPedidoNaSemana.has(loja.negocio.id)).length
    },
    rede: {
      emAnalise: entregadores.filter((item) => item.situacao === 'em_analise').length,
      aprovados: entregadores.filter((item) => item.situacao === 'aprovado').length
    }
  };
}

export type LojaDaCentral = {
  id: string;
  nome: string;
  cidade: string;
  slug?: string;
  donoId?: string;
  /** Quem da equipe cadastrou o dono (o atendente só reenvia o acesso das lojas que cadastrou). */
  donoCriadoPor?: string;
  donoNome?: string;
  donoEmail?: string;
  criadaEm?: string;
  noApp: boolean;
  aberta: boolean;
  ultimos30: NumerosDoApp;
  ultimoPedidoEm?: string;
  /** Percentual que vale hoje para a loja, e a regra própria dela (se houver). */
  percentualHoje: number;
  percentualProprio?: number;
  isentoAte?: string;
};

/** Lojas para a Central: quem é o dono, se aparece no app e o que vendeu pelo app nos últimos 30 dias. */
export async function lojasDaCentral(
  agora = new Date()
): Promise<{ comissaoPercentual: number; lojas: LojaDaCentral[] }> {
  const [config, pedidos, lojas, regras] = await Promise.all([
    marketplaceConfig(),
    pedidosDoApp(),
    lojasComAjustes(),
    regrasDeComissao()
  ]);
  const lista = lojas.map(({ negocio, dono, slug, noApp, aberta }) => {
    const daLoja = pedidos.filter((pedido) => pedido.businessId === negocio.id);
    const recentes = daLoja.filter((pedido) => agora.getTime() - Date.parse(pedido.createdAt) < 30 * DIA_MS);
    const ultimo = daLoja.reduce<string | undefined>(
      (maior, pedido) => (!maior || pedido.createdAt > maior ? pedido.createdAt : maior),
      undefined
    );
    return {
      id: negocio.id,
      nome: negocio.name,
      cidade: [negocio.city, negocio.state].filter(Boolean).join('/'),
      ...(slug ? { slug } : {}),
      ...(dono
        ? {
            donoId: dono.id,
            donoNome: dono.name,
            donoEmail: dono.email,
            criadaEm: dono.createdAt,
            donoCriadoPor: dono.createdBy
          }
        : {}),
      noApp,
      aberta,
      ultimos30: somar(recentes, config.commissionPercent, regras),
      percentualHoje: percentualDaLoja(config.commissionPercent, regras.get(negocio.id), saoPauloDay(agora)),
      ...(regras.get(negocio.id)?.percentual !== undefined
        ? { percentualProprio: regras.get(negocio.id)!.percentual }
        : {}),
      ...(regras.get(negocio.id)?.isentoAte ? { isentoAte: regras.get(negocio.id)!.isentoAte } : {}),
      ...(ultimo ? { ultimoPedidoEm: ultimo } : {})
    };
  });
  return {
    comissaoPercentual: config.commissionPercent,
    lojas: lista.sort((a, b) => b.ultimos30.vendas - a.ultimos30.vendas || a.nome.localeCompare(b.nome, 'pt-BR'))
  };
}
