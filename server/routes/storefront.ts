import { campanhasDeFrete, freteComCampanha, configDaRede } from '../services/configRede';
import { campanhaQueVale } from '../../src/utils/freteRede';
import type { FreteComCampanha } from '../../src/utils/freteRede';
import { MENSAGEM_DE_AVISO, MENSAGEM_SO_PIX, ocorrenciasNaPorta, regraDaPorta } from '../../src/utils/reincidencia';
import { resumoDoInicio } from '../../src/utils/inicioDoDia';
import { MIN_SAMPLES, suggestPrepTimes } from '../../src/utils/linhaDoTempo';
import { subscribeOrder, unsubscribeOrder, validSubscription, vapidKeys } from '../services/pushPedido';
import {
  cashbackCodeAvailable,
  CashbackCodeError,
  cashbackPassValid,
  confirmCashbackCode,
  requestCashbackCode
} from '../services/cashbackCodigo';
import { randomUUID } from 'node:crypto';
import {
  decodeDataImage,
  fotosGuardadas,
  guardarFotosDaLoja,
  imageVersion,
  publicImageUrl,
  type FotoPronta,
  type PublicImageKind
} from '../services/imagensPublicas';
import { emailPending } from '../auth/emailConfirmation';
import { Router } from 'express';
import type {
  AbandonedCheckout,
  OrderFulfillment,
  StorefrontOrderItem,
  WhatsAppMessage,
  Business,
  User,
  Coupon,
  Courier,
  Customer,
  DeliveryZone,
  MenuProduct,
  OptionLibraryGroup,
  Order,
  OrderSource,
  PublicStorefront,
  StorefrontCustomerAddress,
  StorefrontDelivery,
  StorefrontOrder,
  StorefrontOrderStatus,
  StorefrontAppearance,
  StorefrontSettings
} from '../../src/types';
import {
  couponDiscount,
  couponProblem,
  normalizeCouponCode,
  publicCoupon,
  describeCoupon
} from '../../src/utils/coupons';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { percentualParaPedidoNovo } from '../services/comissao';
import {
  SEM_COBERTURA,
  coberturaDoPonto,
  faltaParaMinimo,
  pontoNoPoligono,
  regiaoDoPonto,
  temCobertura
} from '../../src/utils/coberturaEntrega';
import { customerHistory } from '../../src/utils/clienteFrequente';
import { phoneKey } from '../../src/utils/crm';
import { cancelMessage, cancelReasonLabel, isCancelReason } from '../../src/utils/cancelamento';
import { hasRequiredChoice, itemLabel, resolveSelection, sanitizeOptionGroups } from '../../src/utils/productOptions';
import { applyOptionLibrary, sanitizeOptionLibrary } from '../../src/utils/optionLibrary';
import { compilePizzaMenu, sanitizeProductPizza } from '../../src/utils/pizza';
import {
  bestSellers,
  computeMenuReport,
  saoPauloDay as menuStatsDay,
  type MenuStatsDay
} from '../../src/utils/relatorioCardapio';
import { applyPromotions, type Promotion } from '../../src/utils/promocoes';
import { openingStatus, sanitizeOpeningHours } from '../../src/utils/horario';
import { menuFor, orderBlock, sanitizeSchedule } from '../../src/utils/cardapio';
import { reachedMilestone } from '../../src/utils/marcos';
import { menuCategories, saveMenuCategories } from '../services/menuCategories';
import { reportServerError } from '../services/errorReports';
import { normalizePixKey, pixPayload } from '../../src/utils/pix';
import { scheduleConfig, validateSchedule } from '../../src/utils/agendamento';
import {
  CASHBACK_PAUSED,
  cashbackBalance,
  cashbackConfig,
  cashbackEarning,
  cashbackToUse
} from '../../src/utils/cashback';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';
import { currentBusiness } from '../services/currentBusiness';
import { businessFeatures, requireFeature } from '../services/access';
import { geocodeAddress, isGeocodeCached } from '../services/geocoding';
import { couponUsage } from '../services/couponUsage';
import { parseReview, summarizeReviews } from '../services/satisfaction';
import { parseStaffOrder } from '../validation/staffOrders';
import { isSocialNetwork } from '../../src/utils/canalDeVenda';
import { autoIssueOnFinish } from '../services/fiscal/invoices';
import { publishLiveEvent, subscribeLiveEvents } from '../services/liveEvents';
import { notifyOrderChange, onOrderPaid } from '../services/orderHooks';
import { hasPermission, requirePermission } from '../services/team';
import { nextTicketNumber, ticketPeriodFor } from '../services/numeroComanda';
import { AttemptLimiter } from '../auth/attempts';
import type { Permission } from '../../src/config/equipe';
import { applyOrderEffects } from '../services/orderEffects';
import { courierLocationFor } from '../services/couriers';
import { checkRush, endRushPause, estimateFor, withLiveEstimate } from '../services/prazo';
import { rushPaused, sanitizeRush, DEFAULT_RUSH } from '../../src/utils/prazo';
import { instagramHandle } from '../../src/utils/instagram';
import { recordActivity, recordCategoryChange, recordMenuChange, recordSettingsChange } from '../services/activity';
import {
  ensurePixCharge,
  pixChargeForOrder,
  publicPixCharge,
  settleCancelledOrderPayment,
  toCents
} from '../services/payments/charges';
import { activePixProvider, gatewaySettingsFor, pixOnlineAtivo } from '../services/payments/settings';
import { accepts, sanitizePaymentMethods } from '../../src/utils/formasPagamento';
import { appendStatusStep } from '../../src/utils/linhaDoTempo';
import { historicoDePedidos } from '../../src/utils/historicoPedidos';

const router = Router();
/** Quantos pedidos encerrados a lista do painel inclui, além dos que estão em andamento. */
export const CLOSED_ORDERS_ON_BOARD = 100;
/** Intervalo do sinal de vida do canal de eventos; o painel reconecta se ficar bem mais que isso sem receber nada. */
const LIVE_HEARTBEAT_MS = 15_000;
const orderStatuses: StorefrontOrderStatus[] = ['waiting', 'preparing', 'ready', 'delivery', 'finished', 'cancelled'];
const requestWindows = new Map<string, number[]>();

/** Tamanho máximo da foto (data URL) de um produto: ~700 KB de texto, folgado para uma foto de 640 px. */
const MAX_PRODUCT_IMAGE_LENGTH = 700_000;
/** Só aceita data URL de imagem; texto qualquer ou foto truncada não vira produto com imagem quebrada. */
export const validImage = (value: unknown) =>
  typeof value === 'string' &&
  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value) &&
  value.length <= MAX_PRODUCT_IMAGE_LENGTH
    ? value
    : undefined;
/** Capa do cardápio: horizontal, pode ser um pouco maior que a foto de produto. */
const MAX_COVER_LENGTH = 900_000;

/** Aparência do cardápio vinda do painel. Foto inválida ou grande demais é descartada; texto é cortado. */
function sanitizeAppearance(value: unknown, previous?: StorefrontAppearance): StorefrontAppearance | undefined {
  if (value === undefined) return previous;
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const image = (raw: unknown, max: number) =>
    typeof raw === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(raw) && raw.length <= max
      ? raw
      : undefined;
  const appearance: StorefrontAppearance = {};
  const logo = image(input.logo, MAX_PRODUCT_IMAGE_LENGTH);
  const cover = image(input.cover, MAX_COVER_LENGTH);
  const headline = text(input.headline, 60);
  const tagline = text(input.tagline, 160);
  const instagram = instagramHandle(input.instagram);
  if (logo) appearance.logo = logo;
  if (cover) appearance.cover = cover;
  if (headline) appearance.headline = headline;
  if (tagline) appearance.tagline = tagline;
  if (instagram) appearance.instagram = instagram;
  return Object.keys(appearance).length ? appearance : undefined;
}

/** Pedidos da loja nos últimos `days` dias (para os "Mais pedidos" e o relatório do cardápio). */
async function recentOrders(businessId: string, days: number) {
  const since = Date.now() - days * 86_400_000;
  return (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId)).filter(
    (order) => Date.parse(order.createdAt) >= since
  );
}

/** Lista de ids de produto vinda do painel (sem repetir, até `max`). */
const productIdList = (value: unknown, max: number) =>
  Array.isArray(value) ? [...new Set(value.map((id) => text(id, 100)).filter(Boolean))].slice(0, max) : [];

/** Destaques do topo: desligado (undefined), mais pedidos (auto) ou escolhidos (manual). */
function sanitizeHighlights(value: unknown, previous?: StorefrontSettings['highlights']) {
  if (value === undefined) return previous;
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  if (input.mode !== 'auto' && input.mode !== 'manual') return undefined;
  const title = text(input.title, 40);
  return { mode: input.mode, productIds: productIdList(input.productIds, 12), ...(title ? { title } : {}) } as const;
}

function sanitizeUpsell(value: unknown, previous?: StorefrontSettings['upsell']) {
  if (value === undefined) return previous;
  const productIds = productIdList((value as Record<string, unknown> | null)?.productIds, 8);
  return productIds.length ? { productIds } : undefined;
}

/** Foto de perfil do dono da loja (a conta sem cargo de equipe), usada como logo quando não há logo próprio. */
export async function ownerAvatar(businessId: string) {
  const users = await readCollectionBy<User>('users', 'businessId', businessId);
  return users.find((user) => !user.teamRole && user.avatarUrl)?.avatarUrl;
}

/** Hora de São Paulo (ex.: 20:35) para dizer ao cliente quando a loja volta. */
const busyTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const text = (value: unknown, max = 160) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const amount = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
const slugify = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Apóstrofo some em vez de virar hífen: "Toni Burguer's" vira "toni-burguers".
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'delivery';
/** Endereço automático (nome da loja + começo do código), e não um escolhido à mão. */
const isAutomaticSlug = (slug: string, business: Business) =>
  slug.endsWith(`-${business.id.slice(0, 6).toLowerCase()}`);
export const publicSlug = (business: Business) => `${slugify(business.name)}-${business.id.slice(0, 6).toLowerCase()}`;

export function defaultSettings(business: Business): StorefrontSettings {
  return {
    id: business.id,
    businessId: business.id,
    slug: publicSlug(business),
    enabled: true,
    acceptingOrders: true,
    autoAcceptOrders: false,
    deliveryEnabled: true,
    pickupEnabled: true,
    defaultDeliveryFee: 6,
    minimumOrder: 0,
    estimatedDeliveryMinutes: 50,
    estimatedPickupMinutes: 25,
    updatedAt: new Date().toISOString()
  };
}

/** Junta o endereço que sai à lista dos anteriores (sem repetir o atual), guardando os 10 mais recentes. */
function withPreviousSlug(settings: StorefrontSettings, nextSlug: string): string[] | undefined {
  const list = [settings.slug, ...(settings.previousSlugs ?? [])].filter((item) => item && item !== nextSlug);
  const unique = Array.from(new Set(list)).slice(0, 10);
  return unique.length ? unique : undefined;
}

/**
 * O nome da loja mudou: o endereço do cardápio acompanha o nome novo. O endereço antigo fica guardado e continua
 * abrindo o cardápio (QR Codes impressos, links já enviados), que então mostra o endereço novo.
 */
export async function syncStoreSlug(before: Business, after: Business) {
  const slug = publicSlug(after);
  if (slug === publicSlug(before)) return;
  await mutateCollection<StorefrontSettings, true>('storefront-settings', (items) => {
    const index = items.findIndex((item) => item.businessId === after.id);
    const current = index >= 0 ? items[index] : defaultSettings(before);
    // Endereço escolhido à mão (sem o "-código" da loja no fim) não muda com o nome.
    if (current.slug === slug || !isAutomaticSlug(current.slug, after)) return null;
    const updated: StorefrontSettings = {
      ...current,
      slug,
      previousSlugs: withPreviousSlug(current, slug),
      updatedAt: new Date().toISOString()
    };
    return {
      items: index >= 0 ? items.map((item, i) => (i === index ? updated : item)) : [...items, updated],
      result: true
    };
  });
  businessIdBySlug.clear();
}

/**
 * Lojas que mudaram de nome antes de o endereço acompanhar o nome: alinha uma vez, quando o servidor sobe.
 * Só mexe em endereços automáticos (nome + começo do código da loja); o antigo continua abrindo o cardápio.
 */
export async function alignStoreSlugs() {
  const businesses = new Map((await readCollection<Business>('businesses')).map((item) => [item.id, item]));
  const changed = await mutateCollection<StorefrontSettings, number>('storefront-settings', (items) => {
    let count = 0;
    const next = items.map((item) => {
      const business = businesses.get(item.businessId);
      if (!business) return item;
      const slug = publicSlug(business);
      if (item.slug === slug || !isAutomaticSlug(item.slug, business)) return item;
      count++;
      return { ...item, slug, previousSlugs: withPreviousSlug(item, slug), updatedAt: new Date().toISOString() };
    });
    return count ? { items: next, result: count } : null;
  });
  if (changed) businessIdBySlug.clear();
  return changed ?? 0;
}

async function settingsFor(business: Business, persist = false) {
  const existing = (await readCollection<StorefrontSettings>('storefront-settings')).find(
    (item) => item.businessId === business.id
  );
  if (existing) return existing;
  const created = defaultSettings(business);
  if (persist)
    await mutateCollection<StorefrontSettings, StorefrontSettings>('storefront-settings', (items) => ({
      items: [...items, created],
      result: created
    }));
  return created;
}

/** Produtos da loja com as promoções programadas que valem agora. */
export async function liveCatalog(businessId: string) {
  const [products, promotions] = await Promise.all([
    readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId),
    readCollectionBy<Promotion>('promotions', 'businessId', businessId)
  ]);
  return applyPromotions(products, promotions);
}

/**
 * Endereço salvo → loja. O cardápio aberto consulta a cada 10 segundos: depois da primeira vez, lê só
 * a loja e os ajustes dela, sem ler as de todo mundo. O endereço é sempre conferido nos ajustes lidos
 * (a loja pode ter trocado de endereço). Só entra aqui quem tem endereço salvo nos ajustes.
 */
const businessIdBySlug = new Map<string, string>();

async function findStoreBySlug(slug: string) {
  const knownId = businessIdBySlug.get(slug);
  if (knownId) {
    const [[saved], business] = await Promise.all([
      readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', knownId),
      findOne<Business>('businesses', knownId)
    ]);
    if ((saved?.slug === slug || saved?.previousSlugs?.includes(slug)) && business) return { business, saved };
    businessIdBySlug.delete(slug);
  }
  const businesses = await readCollection<Business>('businesses');
  const allSettings = await readCollection<StorefrontSettings>('storefront-settings');
  // Endereço atual primeiro; depois, um endereço antigo (a loja mudou de nome).
  const saved =
    allSettings.find((item) => item.slug === slug) ?? allSettings.find((item) => item.previousSlugs?.includes(slug));
  const business = saved
    ? businesses.find((item) => item.id === saved.businessId)
    : businesses.find((item) => publicSlug(item) === slug);
  if (saved && business) {
    if (businessIdBySlug.size >= 10_000) businessIdBySlug.clear();
    businessIdBySlug.set(slug, business.id);
  }
  return { business, saved };
}

export async function resolvePublicStore(slug: string) {
  const { business, saved } = await findStoreBySlug(slug);
  if (!business) return null;
  // O plano do dono decide: sem plano ativo a loja não recebe pedidos; sem CRM, não há cashback.
  const features = await businessFeatures(business.id);
  const base = saved ?? defaultSettings(business);
  // Fora do horário de funcionamento a loja também fica fechada (a pausa manual continua valendo).
  const opening = openingStatus(base.openingHours);
  // Conta nova sem o e-mail confirmado: o cardápio ainda não foi publicado.
  const [owner] = business.userId ? await readCollectionBy<User>('users', 'id', business.userId) : [];
  const published = !emailPending(owner);
  // Cozinha cheia: o freio automático pausa a loja por alguns minutos (vale também para agendados).
  const busy = rushPaused(base);
  const settings: StorefrontSettings = {
    ...(await withLiveEstimate(business.id, base)),
    enabled: base.enabled && published,
    acceptingOrders: base.acceptingOrders && !busy && features.includes('operations') && opening.open && published,
    cashbackEnabled: !CASHBACK_PAUSED && Boolean(base.cashbackEnabled) && features.includes('crm'),
    // Pix online desligado no sistema: o cardápio não oferece o QR Code (só o Pix na entrega ou na retirada).
    pix: base.pix && !pixOnlineAtivo() ? { ...base.pix, enabled: false } : base.pix
  };
  // Pode receber pedido agendado: loja não pausada e plano ativo (mesmo fora do horário).
  const orderable = base.acceptingOrders && !busy && features.includes('operations') && published;
  return { business, settings, features, opening, orderable, busyUntil: busy ? base.rushPause!.until : undefined };
}

function validPoint(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((part) => typeof part === 'number' && Number.isFinite(part))
  );
}

function publicDeliveryAddress(value: unknown): StorefrontCustomerAddress | undefined {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const address: StorefrontCustomerAddress = {
    cep: text(input.cep, 9).replace(/\D/g, ''),
    street: text(input.street),
    number: text(input.number, 20),
    complement: text(input.complement, 80),
    neighborhood: text(input.neighborhood, 80),
    city: text(input.city, 80),
    state: text(input.state, 2).toUpperCase()
  };
  return address.cep.length === 8 && address.street && address.number && address.city && address.state.length === 2
    ? address
    : undefined;
}

async function addressPoint(address: StorefrontCustomerAddress): Promise<[number, number] | undefined> {
  const result = await geocodeAddress(address);
  return result ? [result.latitude, result.longitude] : undefined;
}

/** Mantidos pelo nome antigo: a regra fica em `coberturaEntrega` (a mesma da vitrine e do app). */
export const pointInsidePolygon = pontoNoPoligono;
export const matchingZone = regiaoDoPonto;

/** Configuração de cobertura da loja (regiões, raio geral, taxa padrão e mínimo). */
export const coverageConfig = (settings: StorefrontSettings, delivery: StorefrontDelivery | undefined) => ({
  zonas: delivery?.zones ?? [],
  loja: delivery?.address?.center,
  raioKm: delivery?.maxRadiusKm ?? 0,
  taxaPadrao: delivery?.radiusFee ?? settings.defaultDeliveryFee ?? 0,
  minimoLoja: settings.minimumOrder ?? 0
});

export function deliveryQuote(
  settings: StorefrontSettings,
  delivery: StorefrontDelivery | undefined,
  fulfillment: 'delivery' | 'pickup',
  subtotal: number,
  point?: [number, number]
) {
  if (fulfillment === 'pickup') {
    if (!settings.pickupEnabled) return { error: 'A retirada não está disponível no momento.' };
    return { fee: 0, minimumOrder: settings.minimumOrder, zoneId: undefined };
  }
  if (!settings.deliveryEnabled) return { error: 'A entrega não está disponível no momento.' };
  const cobertura = coberturaDoPonto(coverageConfig(settings, delivery), point);
  if (!cobertura.atende) return { error: cobertura.motivo };
  const falta = faltaParaMinimo(subtotal, cobertura.minimo);
  if (falta) return { error: falta };
  return { fee: cobertura.taxa, minimumOrder: cobertura.minimo, zoneId: cobertura.zona?.id };
}

export function initialStorefrontOrderStatus(settings: StorefrontSettings): StorefrontOrderStatus {
  return settings.autoAcceptOrders ? 'preparing' : 'waiting';
}

/**
 * Que pedido do cliente na loja é este (1 = o primeiro), pelo telefone: conta os pedidos dele que não foram
 * cancelados. Sem telefone que identifique alguém, não marca nada.
 */
export function customerOrderCountFor(orders: StorefrontOrder[], businessId: string, phone: string | undefined) {
  const digits = digitsOf(phone ?? '');
  if (digits.length < 10) return undefined;
  return (
    orders.filter(
      (item) => item.businessId === businessId && item.status !== 'cancelled' && digitsOf(item.customerPhone) === digits
    ).length + 1
  );
}

/**
 * Desde quando o cliente pede na loja (o pedido mais antigo dele, pelo telefone, sem os cancelados). Sem pedido
 * anterior ou sem telefone que identifique alguém, não marca nada.
 */
export function customerSinceFor(orders: StorefrontOrder[], businessId: string, phone: string | undefined) {
  const digits = digitsOf(phone ?? '');
  if (digits.length < 10) return undefined;
  let first: string | undefined;
  for (const item of orders)
    if (
      item.businessId === businessId &&
      item.status !== 'cancelled' &&
      digitsOf(item.customerPhone) === digits &&
      (!first || item.createdAt < first)
    )
      first = item.createdAt;
  return first;
}

/**
 * Pedidos antigos (de antes de gravar "cliente desde"): completa com o pedido mais antigo do mesmo telefone no
 * histórico da loja, sem os cancelados. Só quando há um pedido anterior a este.
 */
export function withCustomerSince(board: StorefrontOrder[], history: StorefrontOrder[]) {
  const first = new Map<string, string>();
  for (const item of history) {
    if (item.status === 'cancelled') continue;
    const digits = digitsOf(item.customerPhone ?? '');
    if (digits.length < 10) continue;
    const key = `${item.businessId}:${digits}`;
    const known = first.get(key);
    if (!known || item.createdAt < known) first.set(key, item.createdAt);
  }
  return board.map((order) => {
    if (order.customerSince) return order;
    const since = first.get(`${order.businessId}:${digitsOf(order.customerPhone ?? '')}`);
    return since && since < order.createdAt ? { ...order, customerSince: since } : order;
  });
}

/** Próximo número de pedido do estabelecimento; vale para todas as origens. */
export function nextOrderNumber(orders: StorefrontOrder[], businessId: string) {
  return Math.max(2000, ...orders.filter((item) => item.businessId === businessId).map((item) => item.orderNumber)) + 1;
}

const ORDER_CHANNELS: Record<OrderSource, string> = {
  site: 'Cardápio digital',
  pdv: 'PDV',
  whatsapp: 'WhatsApp',
  ifood: 'iFood'
};
const customerIdFor = (businessId: string, phoneDigits: string) => `site-${businessId}-${phoneDigits}`;

/** Telefone comparável: com ou sem o 55 do Brasil, é o mesmo cliente. */
const digitsOf = phoneKey;

/**
 * Recalcula o cadastro do cliente (pedidos, total gasto, ticket, último pedido) a partir
 * dos pedidos dele que valem: sem cancelados e sem os de valor ainda a confirmar. Recalcular
 * em vez de somar garante que cancelar ou editar um pedido corrija os números.
 * Devolve o id do cliente, ou '' quando o telefone não identifica ninguém.
 */
export async function refreshCustomer(order: Pick<StorefrontOrder, 'businessId' | 'customerName' | 'customerPhone'>) {
  const phoneDigits = digitsOf(order.customerPhone);
  if (phoneDigits.length < 10) return '';
  const customerId = customerIdFor(order.businessId, phoneDigits);
  const counted = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', order.businessId))
    .filter((item) => digitsOf(item.customerPhone) === phoneDigits && item.status !== 'cancelled' && !item.totalPending)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  await mutateCollection<Customer, undefined>('customers', (customers) => {
    // Cadastros antigos podem ter o 55 no id: são reaproveitados (com etiquetas e anotações) em vez de duplicados.
    let index = customers.findIndex((item) => item.id === customerId);
    if (index < 0)
      index = customers.findIndex(
        (item) =>
          item.businessId === order.businessId && item.id.startsWith('site-') && digitsOf(item.phone) === phoneDigits
      );
    if (index < 0 && !counted.length) return null;
    const before = index >= 0 ? customers[index] : undefined;
    const totalSpent = Math.round(counted.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    const latest = counted[counted.length - 1];
    const customer: Customer = {
      id: customerId,
      businessId: order.businessId,
      name: latest?.customerName ?? order.customerName,
      phone: latest?.customerPhone ?? order.customerPhone,
      totalOrders: counted.length,
      totalSpent,
      averageTicket: counted.length ? Math.round((totalSpent / counted.length) * 100) / 100 : 0,
      lastOrderAt: latest?.createdAt ?? before?.lastOrderAt ?? '',
      createdAt: before?.createdAt ?? counted[0]?.createdAt ?? new Date().toISOString(),
      // Etiquetas e anotações são do CRM: o recálculo dos números não as apaga.
      tags: before?.tags,
      notes: before?.notes
    };
    const next = [...customers];
    if (index >= 0) next[index] = customer;
    else next.push(customer);
    return { items: next, result: undefined };
  });
  return customerId;
}

/**
 * Mantém o cadastro do cliente e a base de análise ('orders') em dia com um
 * pedido novo ou editado. `previous` é a versão anterior, quando é uma edição.
 */
export async function recordOrderEffects(order: StorefrontOrder, previous?: StorefrontOrder) {
  const customerId = await refreshCustomer(order);
  // Na edição, o pedido pode ter mudado de telefone: o cliente antigo perde esse pedido.
  if (previous && digitsOf(previous.customerPhone) !== digitsOf(order.customerPhone)) await refreshCustomer(previous);

  // Pedido sem valor confirmado não entra nos indicadores de faturamento e ticket.
  const analytics: Order = {
    id: order.id,
    businessId: order.businessId,
    customerId,
    total: order.total,
    items: order.items.map((item) => `${item.quantity}x ${itemLabel(item)}`),
    channel: ORDER_CHANNELS[order.source ?? 'site'],
    status: order.status,
    createdAt: order.createdAt
  };
  await mutateCollection<Order, undefined>('orders', (orders) => {
    const rest = orders.filter((item) => item.id !== order.id);
    return { items: order.totalPending ? rest : [...rest, analytics], result: undefined };
  });
}

function limitPublicRequest(key: string) {
  const now = Date.now();
  const recent = (requestWindows.get(key) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 12) return false;
  recent.push(now);
  requestWindows.set(key, recent);
  // Muitos visitantes diferentes: a chave mais antiga sai, para a memória do servidor não crescer sem fim.
  if (requestWindows.size > 10_000) requestWindows.delete(requestWindows.keys().next().value!);
  return true;
}

router.get(
  '/public/:slug',
  wrap(async (req, res) => {
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const savedProducts = await liveCatalog(resolved.business.id);
    const pixProvider = activePixProvider(await gatewaySettingsFor(resolved.business.id));
    // Sem nenhuma área de entrega ativa, a entrega não é oferecida: o cliente não preenche o endereço à toa
    // para só no fim descobrir que não entregamos (o pedido seria recusado de qualquer jeito).
    const storeDelivery = (
      await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', resolved.business.id)
    )[0];
    const deliveryEnabled =
      resolved.settings.deliveryEnabled && temCobertura(coverageConfig(resolved.settings, storeDelivery));
    const liveCoupons = (await readCollectionBy<Coupon>('coupons', 'businessId', resolved.business.id)).filter(
      (coupon) => coupon.active && (!coupon.expiresOn || coupon.expiresOn >= saoPauloDay(new Date()))
    );
    // Cupom com limite de usos não é anunciado: pode acabar antes de o cliente pedir.
    const welcome = liveCoupons.find((coupon) => coupon.firstOrderOnly && coupon.maxUses === undefined);
    const response: PublicStorefront = {
      business: {
        name: resolved.business.name,
        description: resolved.business.description,
        city: resolved.business.city,
        state: resolved.business.state,
        whatsapp: resolved.business.whatsapp,
        instagram: resolved.business.instagram,
        logo: resolved.settings.appearance?.logo || (await ownerAvatar(resolved.business.id))
      },
      // O logo já vai em business.logo: não manda a mesma foto duas vezes.
      settings: {
        ...resolved.settings,
        deliveryEnabled,
        appearance: resolved.settings.appearance ? { ...resolved.settings.appearance, logo: undefined } : undefined
      },
      opening: resolved.opening.text ? resolved.opening : undefined,
      orderable: resolved.orderable,
      busyUntil: resolved.busyUntil,
      // Pausado, fora do horário ou de categoria escondida não vai; esgotado vai (o cliente vê, mas não pede).
      products: menuFor(savedProducts, await menuCategories(resolved.business.id, savedProducts), 'storefront'),
      couponsAvailable: liveCoupons.length > 0,
      welcomeCoupon: welcome ? { code: welcome.code, description: describeCoupon(welcome) } : undefined,
      // Pix automático pelo gateway da loja.
      pixAutomatic: pixProvider ? { provider: pixProvider } : undefined,
      // Gorjeta (ligada na Central) e a campanha de frete que vale agora para esta loja.
      ...(await (async () => {
        const [config, campanhas] = await Promise.all([configDaRede(), campanhasDeFrete()]);
        const campanha = campanhaQueVale(campanhas, resolved.business.id, Date.now());
        return {
          gorjeta: config.gorjeta.ligada ? { opcoesCentavos: config.gorjeta.opcoesCentavos } : undefined,
          campanhaFrete: campanha
            ? {
                nome: campanha.nome,
                tipo: campanha.tipo,
                ...(campanha.tipo === 'desconto' ? { descontoCentavos: campanha.descontoCentavos } : {})
              }
            : undefined
        };
      })())
    };
    // Destaques e "Peça também": só produtos que o cliente consegue pedir agora (à venda e não esgotados).
    const orderable = response.products.filter((product) => !product.soldOut).map((product) => product.id);
    const highlightSettings = resolved.settings.highlights;
    if (highlightSettings) {
      const productIds =
        highlightSettings.mode === 'manual'
          ? highlightSettings.productIds.filter((id) => orderable.includes(id))
          : bestSellers(await recentOrders(resolved.business.id, 30), orderable);
      if (productIds.length)
        response.highlights = {
          title: highlightSettings.title || (highlightSettings.mode === 'auto' ? 'Mais pedidos' : 'Destaques'),
          productIds
        };
    }
    const upsellIds = resolved.settings.upsell?.productIds.filter((id) => orderable.includes(id)) ?? [];
    if (upsellIds.length) response.upsellIds = upsellIds;
    // O painel guarda as listas; o cliente recebe só o resultado acima.
    response.settings = { ...response.settings, highlights: undefined, upsell: undefined, previousSlugs: undefined };
    // Fotos vão como endereço (baixadas quando aparecem e guardadas pelo navegador), não dentro dos dados.
    const slug = String(req.params.slug);
    response.products = response.products.map((product) =>
      product.image ? { ...product, image: publicImageUrl(slug, 'produto', product.id, product.image) } : product
    );
    response.business.logo = publicImageUrl(slug, 'logo', 'loja', response.business.logo);
    if (response.settings.appearance?.cover)
      response.settings.appearance = {
        ...response.settings.appearance,
        cover: publicImageUrl(slug, 'capa', 'loja', response.settings.appearance.cover)
      };
    res.json(response);
  })
);

/** Uma foto do cardápio digital (produto, logo ou capa), pelo endereço que o cardápio recebeu. */
router.get(
  '/public/:slug/imagem/:kind/:id',
  wrap(async (req, res) => {
    const kind = String(req.params.kind) as PublicImageKind;
    if (!['produto', 'logo', 'capa'].includes(kind)) return res.status(404).end();
    // Só o endereço da loja e os ajustes dela: cada foto não precisa do plano, do horário nem do dono.
    const { business, saved } = await findStoreBySlug(String(req.params.slug));
    const settings = business ? (saved ?? defaultSettings(business)) : null;
    if (!business || !settings?.enabled) return res.status(404).end();
    const pedida = typeof req.query.v === 'string' ? req.query.v : '';
    let foto: FotoPronta | null = null;
    if (kind === 'produto') {
      const id = String(req.params.id);
      // Fotos da loja guardadas na memória; versão desconhecida (foto trocada agora) lê o cardápio de novo.
      let fotos = fotosGuardadas(business.id);
      if (!fotos || (pedida && fotos.get(id)?.version !== pedida))
        fotos = guardarFotosDaLoja(business.id, await liveCatalog(business.id));
      foto = fotos.get(id) ?? null;
    } else {
      const data =
        kind === 'logo' ? settings.appearance?.logo || (await ownerAvatar(business.id)) : settings.appearance?.cover;
      const image = decodeDataImage(data);
      if (image && data) foto = { ...image, version: imageVersion(data) };
    }
    if (!foto) return res.status(404).end();
    res.setHeader('Content-Type', foto.type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Com a versão certa no endereço, a foto não muda nunca (foto nova = endereço novo).
    res.setHeader(
      'Cache-Control',
      pedida === foto.version ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
    );
    res.send(foto.body);
  })
);

async function findCoupon(businessId: string, rawCode: unknown) {
  const code = normalizeCouponCode(text(rawCode, 40));
  if (!code) return null;
  return (
    (await readCollectionBy<Coupon>('coupons', 'businessId', businessId)).find((coupon) => coupon.code === code) ?? null
  );
}

/** Confere o cupom digitado no checkout. O desconto final é recalculado ao criar o pedido. */
router.post(
  '/public/:slug/coupon',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`cupom:${req.ip}:${req.params.slug}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const coupon = await findCoupon(resolved.business.id, req.body?.code);
    if (!coupon) return res.status(404).json({ message: 'Cupom não encontrado.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', resolved.business.id);
    const problem = couponProblem(coupon, {
      subtotal: amount(req.body?.subtotal),
      fulfillment: req.body?.fulfillment === 'pickup' ? 'pickup' : 'delivery',
      now: new Date(),
      ...couponUsage(orders, resolved.business.id, coupon.code, text(req.body?.customerPhone, 24))
    });
    if (problem) return res.status(422).json({ message: problem });
    res.json(publicCoupon(coupon));
  })
);

router.post(
  '/public/:slug/quote',
  wrap(async (req, res) => {
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const fulfillment = req.body?.fulfillment === 'pickup' ? 'pickup' : 'delivery';
    const subtotal = amount(req.body?.subtotal);
    const delivery = (
      await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', resolved.business.id)
    )[0];
    const address = fulfillment === 'delivery' ? publicDeliveryAddress(req.body?.address) : undefined;
    if (fulfillment === 'delivery' && !address)
      return res.status(400).json({ message: 'Preencha o endereço completo para calcular a entrega.' });
    if (fulfillment === 'delivery' && !temCobertura(coverageConfig(resolved.settings, delivery)))
      return res.status(422).json({ message: SEM_COBERTURA });
    // A cotação é pública e se repete a cada mudança no carrinho; só endereço novo vai ao mapa,
    // e esse tem limite por visitante (senão um robô esgota o mapa de todas as lojas).
    if (address && !isGeocodeCached(address) && !limitPublicRequest(`mapa:${req.ip}`))
      return res.status(429).json({ message: 'Muitas consultas de endereço. Aguarde um minuto e tente novamente.' });
    let point: [number, number] | undefined;
    try {
      point = address ? await addressPoint(address) : undefined;
    } catch {
      return res.status(503).json({ message: 'Não foi possível consultar o mapa agora. Tente novamente.' });
    }
    const cotada = deliveryQuote(resolved.settings, delivery, fulfillment, subtotal, point);
    if ('error' in cotada) return res.status(422).json({ message: cotada.error });
    // Campanha de frete da Central (frete grátis ou desconto) já entra na cotação.
    const quote =
      fulfillment === 'delivery'
        ? { ...cotada, ...(await freteComCampanha(resolved.business.id, cotada.fee)) }
        : cotada;
    // Cupom inválido não impede a cotação da entrega: volta sem desconto e com o motivo.
    let discount = 0;
    let couponError: string | undefined;
    if (req.body?.couponCode) {
      const coupon = await findCoupon(resolved.business.id, req.body.couponCode);
      const orders = coupon
        ? await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', resolved.business.id)
        : [];
      couponError = !coupon
        ? 'Cupom não encontrado.'
        : (couponProblem(coupon, {
            subtotal,
            fulfillment,
            now: new Date(),
            ...couponUsage(orders, resolved.business.id, coupon.code, text(req.body?.customerPhone, 24))
          }) ?? undefined);
      if (coupon && !couponError) discount = couponDiscount(coupon, subtotal, quote.fee);
    }
    res.json({ ...quote, discount, couponError, total: Math.max(0, subtotal + quote.fee - discount) });
  })
);

/** Dados de um pedido novo como chegam do canal: nada aqui é confiável, tudo é conferido em `createStorefrontOrder`. */
export type NewOrderInput = {
  /** 'marketplace': o cliente chegou pela vitrine do app (o pedido conta para a comissão). */
  via?: unknown;
  customerName?: unknown;
  customerPhone?: unknown;
  fulfillment?: unknown;
  tableNumber?: unknown;
  scheduledFor?: unknown;
  items?: unknown;
  address?: unknown;
  payment?: unknown;
  changeFor?: unknown;
  /** Gorjeta em R$ (só vale com a gorjeta ligada na Central e na entrega). */
  gorjeta?: unknown;
  couponCode?: unknown;
  useCashback?: unknown;
  /** Passe do cashback (o cliente confirmou o WhatsApp com o código): sem ele, o pedido do cardápio não usa saldo. */
  cashbackPass?: unknown;
  checkoutId?: unknown;
  note?: unknown;
  marketingOptIn?: unknown;
  /** Rede social de onde o cliente chegou (src/utils/origemCliente.ts): só vale no cardápio e com o Pixel no plano. */
  origin?: unknown;
};

export type NewOrderOptions = {
  /** Canal do pedido. Vem de quem chama, nunca dos dados recebidos. */
  source?: Extract<OrderSource, 'site' | 'whatsapp'>;
  /**
   * Identificador da operação na origem: repetir com o mesmo valor devolve o pedido já criado, sem criar outro
   * nem repetir estoque, cobrança ou avisos. Vem de quem chama, nunca dos dados recebidos.
   */
  externalId?: string;
  /** Localização enviada pelo cliente: vale no lugar de procurar o endereço no mapa. Vem de quem chama. */
  point?: [number, number];
};

export type NewOrderResult =
  | { order: StorefrontOrder; created: boolean }
  | { error: string; status: 400 | 404 | 409 | 422 | 500 | 503 };

type ResolvedStore = NonNullable<Awaited<ReturnType<typeof resolvePublicStore>>>;
type PreparedOrder = {
  scheduledFor?: string;
  tableNumber?: number;
  customerName: string;
  customerPhone: string;
  items: StorefrontOrderItem[];
  subtotal: number;
  fulfillment: OrderFulfillment;
  address?: StorefrontCustomerAddress;
  quote: { fee: number; zoneId?: string; campanha?: FreteComCampanha['campanha'] };
  payment: StorefrontOrder['payment'];
  pixProvider: ReturnType<typeof activePixProvider>;
};

/** Confere tudo o que não depende dos outros pedidos: loja aberta, itens à venda, preços, endereço, taxa e pagamento. */
async function prepareNewOrder(
  resolved: ResolvedStore,
  input: NewOrderInput,
  knownPoint?: [number, number]
): Promise<PreparedOrder | { error: string; status: 400 | 404 | 409 | 422 | 503 }> {
  const businessId = resolved.business.id;
  if (!resolved.settings.enabled) return { status: 404, error: 'Cardápio não encontrado.' };
  // Agendado: vale mesmo com a loja fechada pelo horário, desde que não esteja pausada.
  const schedule = input.scheduledFor ? validateSchedule(resolved.settings, input.scheduledFor) : null;
  if (schedule && 'error' in schedule) return { status: 400, error: schedule.error };
  const scheduledFor = schedule?.scheduledFor;
  if (scheduledFor ? !resolved.orderable : !resolved.settings.acceptingOrders)
    return {
      status: 409,
      error: resolved.busyUntil
        ? `Estamos com muitos pedidos agora e voltamos a aceitar às ${busyTime(resolved.busyUntil)}.`
        : resolved.opening.open || !resolved.orderable
          ? 'A loja não está aceitando pedidos agora.'
          : `Estamos fechados agora. ${resolved.opening.text}. Você pode agendar o pedido.`
    };

  const tableOrdering = resolved.settings.tableOrdering;
  const tableNumber = input.fulfillment === 'table' ? Math.floor(Number(input.tableNumber)) : undefined;
  if (
    tableNumber !== undefined &&
    (!tableOrdering?.enabled || !(tableNumber >= 1 && tableNumber <= tableOrdering.tables))
  )
    return { status: 400, error: 'Esta mesa não está disponível para pedidos pelo QR Code. Chame o atendente.' };
  if (tableNumber !== undefined && scheduledFor) return { status: 400, error: 'Pedido na mesa não pode ser agendado.' };
  const customerName = text(input.customerName, 80);
  const customerPhone = text(input.customerPhone, 24);
  const phoneDigits = customerPhone.replace(/\D/g, '');
  const phoneOk = phoneDigits.length >= 10 && phoneDigits.length <= 15;
  if (customerName.length < 2 || (tableNumber === undefined ? !phoneOk : phoneDigits.length > 0 && !phoneOk))
    return {
      status: 400,
      error:
        tableNumber === undefined
          ? 'Informe nome e WhatsApp válidos.'
          : 'Informe seu nome (e um WhatsApp válido, se quiser informar).'
    };
  const requested = Array.isArray(input.items)
    ? (input.items.slice(0, 60) as {
        productId?: unknown;
        quantity?: unknown;
        options?: unknown;
        note?: unknown;
      }[])
    : [];
  const catalog = await liveCatalog(businessId);
  const categories = await menuCategories(businessId, catalog);
  const items: StorefrontOrderItem[] = [];
  for (const requestedItem of requested) {
    const product = catalog.find((item) => item.id === requestedItem.productId);
    // Agendado: o item precisa estar à venda na hora da entrega (o almoço executivo das 11h às 15h
    // não pode ser agendado para as 20h), além de agora (o cliente só vê o que está à venda agora).
    const blocked =
      orderBlock(product, categories, 'storefront') ??
      (scheduledFor && orderBlock(product, categories, 'storefront', new Date(scheduledFor))
        ? 'não está disponível no horário agendado'
        : null);
    if (product && blocked)
      return { status: 400, error: `${product.name} ${blocked}. Tire do carrinho para continuar.` };
    const quantity = Math.floor(amount(requestedItem.quantity));
    if (!product || quantity < 1 || quantity > 50) return { status: 400, error: 'Revise os itens do carrinho.' };
    // O preço sai do cardápio e dos complementos escolhidos, nunca de quem chamou.
    const chosen = resolveSelection(product, requestedItem.options);
    if ('error' in chosen) return { status: 400, error: chosen.error };
    const note = text(requestedItem.note, 140);
    items.push({
      productId: product.id,
      name: product.name,
      quantity,
      unitPrice: chosen.unitPrice,
      total: Math.round(chosen.unitPrice * quantity * 100) / 100,
      ...(chosen.options.length ? { options: chosen.options } : {}),
      ...(note ? { note } : {})
    });
  }
  if (!items.length) return { status: 400, error: 'Revise os itens do carrinho.' };
  const subtotal = Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
  const fulfillment: OrderFulfillment =
    tableNumber !== undefined ? 'table' : input.fulfillment === 'pickup' ? 'pickup' : 'delivery';
  let address = fulfillment === 'delivery' ? publicDeliveryAddress(input.address) : undefined;
  if (fulfillment === 'delivery' && !address)
    return { status: 400, error: 'Preencha o endereço completo para entrega.' };
  const delivery = (await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', businessId))[0];
  if (fulfillment === 'delivery' && !temCobertura(coverageConfig(resolved.settings, delivery)))
    return { status: 422, error: SEM_COBERTURA };
  let point: [number, number] | undefined;
  try {
    point = knownPoint ?? (address ? await addressPoint(address) : undefined);
  } catch {
    return { status: 503, error: 'Não foi possível consultar o mapa agora. Tente novamente.' };
  }
  if (address && point) address = { ...address, latitude: point[0], longitude: point[1] };
  // Mesa: sem taxa e sem pedido mínimo de entrega.
  const cotada =
    fulfillment === 'table'
      ? { fee: 0, minimumOrder: 0, zoneId: undefined }
      : deliveryQuote(resolved.settings, delivery, fulfillment, subtotal, point);
  if ('error' in cotada) return { status: 422, error: cotada.error as string };
  // Campanha de frete da Central: o desconto e quem paga ficam gravados no pedido.
  const quote: { fee: number; minimumOrder?: number; zoneId?: string; campanha?: FreteComCampanha['campanha'] } =
    fulfillment === 'delivery' ? { ...cotada, ...(await freteComCampanha(businessId, cotada.fee)) } : cotada;
  const payment = input.payment === 'cash' || input.payment === 'card' ? input.payment : 'pix';
  if (!accepts(resolved.settings, payment))
    return { status: 400, error: 'Esta forma de pagamento não é aceita pela loja. Escolha outra.' };
  // Pix automático (gateway da loja): o valor sai do total gravado abaixo, nunca de quem chamou.
  const pixProvider = payment === 'pix' ? activePixProvider(await gatewaySettingsFor(businessId)) : null;
  return {
    scheduledFor,
    tableNumber,
    customerName,
    customerPhone,
    items,
    subtotal,
    fulfillment,
    address,
    quote,
    payment,
    pixProvider
  };
}

/** Quanto o pedido custaria agora, sem gravar nada (sem cupom nem cashback): usado no resumo do atendente de IA. */
export async function quoteStorefrontOrder(resolved: ResolvedStore, input: NewOrderInput, point?: [number, number]) {
  const prepared = await prepareNewOrder(resolved, input, point);
  if ('error' in prepared) return prepared;
  const { items, subtotal, quote, fulfillment } = prepared;
  return {
    items,
    subtotal,
    fulfillment,
    deliveryFee: quote.fee,
    total: Math.round((subtotal + quote.fee) * 100) / 100
  };
}

/**
 * Instagram/Facebook de onde o cliente chegou. Só é gravado quando o plano tem o Pixel da Meta: sem ele,
 * o CRM vê o pedido como do cardápio digital, sem a origem.
 */
async function socialOriginOf(businessId: string, raw: unknown) {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (!isSocialNetwork(input.network)) return undefined;
  const features = await businessFeatures(businessId).catch((): string[] => []);
  if (!features.includes('pixel')) return undefined;
  return { network: input.network, ad: input.ad === true };
}

/**
 * Cria um pedido com as regras da loja: horário, itens à venda, preço do cardápio, taxa da área de entrega, cupom,
 * cashback e troco, e dispara o que vem depois (cliente, estoque, cobrança Pix, avisos). Único caminho para pedidos
 * feitos pelo cliente, qualquer que seja o canal: valores vindos de fora nunca definem preço, taxa ou total.
 */
export async function createStorefrontOrder(
  resolved: ResolvedStore,
  input: NewOrderInput,
  { source = 'site', externalId, point }: NewOrderOptions = {}
): Promise<NewOrderResult> {
  const businessId = resolved.business.id;
  const sameOperation = (order: StorefrontOrder) => order.businessId === businessId && order.externalId === externalId;
  // Antes das validações: a repetição recebe o pedido que já existe, mesmo que a loja tenha fechado ou o item acabado.
  if (externalId) {
    const existing = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId)).find(
      sameOperation
    );
    if (existing) return { order: existing, created: false };
  }
  const prepared = await prepareNewOrder(resolved, input, point);
  if ('error' in prepared) return prepared;
  const {
    scheduledFor,
    tableNumber,
    customerName,
    customerPhone,
    items,
    subtotal,
    fulfillment,
    address,
    quote,
    payment,
    pixProvider
  } = prepared;
  // Gorjeta (ligada na Central, só entrega): soma no total e vai 100% para o entregador da rede.
  const gorjetaPedida = amount(input.gorjeta);
  const gorjeta =
    fulfillment === 'delivery' && gorjetaPedida && gorjetaPedida > 0 && (await configDaRede()).gorjeta.ligada
      ? Math.min(100, Math.round(gorjetaPedida * 100) / 100)
      : undefined;
  const coupon = input.couponCode ? await findCoupon(businessId, input.couponCode) : null;
  const social = source === 'site' ? await socialOriginOf(businessId, input.origin) : undefined;
  if (input.couponCode && !coupon)
    return { status: 422, error: 'Cupom não encontrado. Remova o cupom para continuar.' };
  const now = new Date();
  // Número da comanda (quando a loja recomeça a numeração todo dia): lido antes de gravar o pedido.
  const ticketSince = await ticketPeriodFor(businessId);
  // Pedido pela vitrine do app: o percentual de comissão de agora fica gravado nele (o histórico não muda depois).
  const doApp = source === 'site' && input.via === 'marketplace';
  const percentualDoApp = doApp ? await percentualParaPedidoNovo(businessId) : undefined;
  const outcome = await mutateCollection<
    StorefrontOrder,
    { order: StorefrontOrder; created: boolean } | { error: string }
  >('storefront-orders', (orders) => {
    // Conferido de novo dentro da transação: duas repetições ao mesmo tempo passam juntas pela consulta lá de cima.
    const existing = externalId ? orders.find(sameOperation) : undefined;
    if (existing) return { items: orders, result: { order: existing, created: false } };
    // Limite de usos conferido dentro da transação: dois pedidos ao mesmo tempo não passam do limite.
    const problem = coupon
      ? couponProblem(coupon, {
          subtotal,
          fulfillment,
          now,
          ...couponUsage(orders, businessId, coupon.code, customerPhone)
        })
      : null;
    if (problem) return { items: orders, result: { error: `${problem} Remova o cupom para continuar.` } };
    // Reincidência na porta (recusou ou não atendeu o entregador): da 3ª vez em 60 dias, a entrega só sai paga antes.
    if (fulfillment === 'delivery' && regraDaPorta(ocorrenciasNaPorta(orders, customerPhone, now.getTime())).soPix) {
      if (!pixOnlineAtivo())
        return {
          items: orders,
          result: {
            error:
              'Este telefone teve entregas recusadas ou sem resposta: a entrega só sai com o pagamento antecipado, que esta loja ainda não aceita. Escolha retirar na loja.'
          }
        };
      if (payment !== 'pix') return { items: orders, result: { error: MENSAGEM_SO_PIX } };
    }
    const discount = coupon ? couponDiscount(coupon, subtotal, quote.fee) : 0;
    // Saldo de cashback conferido dentro da transação: o mesmo crédito não paga dois pedidos.
    // Pelo cardápio, só quem confirmou o número com o código usa o saldo dele. Pelo WhatsApp, o número é o da conversa.
    const ownsPhone =
      source !== 'site' || cashbackPassValid(businessId, customerPhone, input.cashbackPass, now.getTime());
    const cashbackUsed =
      input.useCashback === true && cashbackConfig(resolved.settings).enabled && ownsPhone
        ? cashbackToUse(cashbackBalance(customerOrders(orders, businessId, customerPhone), now).balance, {
            subtotal,
            discount,
            discountKind: coupon?.kind
          })
        : 0;
    const total = Math.max(
      0,
      Math.round((subtotal + quote.fee - discount - cashbackUsed + (gorjeta ?? 0)) * 100) / 100
    );
    // Troco para menos que o total não faz sentido (o entregador sairia sem saber quanto levar).
    const changeFor = payment === 'cash' ? amount(input.changeFor) || undefined : undefined;
    if (changeFor !== undefined && changeFor < total)
      return {
        items: orders,
        result: {
          error: `O troco precisa ser para um valor igual ou maior que o total (${total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`
        }
      };
    const orderNumber = nextOrderNumber(orders, businessId);
    const ticketNumber = nextTicketNumber(orders, businessId, ticketSince);
    const customerOrderCount = customerOrderCountFor(orders, businessId, customerPhone);
    const customerSince = customerSinceFor(orders, businessId, customerPhone);
    // Agendado espera em "Novos": vai para o preparo perto do horário.
    // Pix automático: não vai para a cozinha antes de pago (na mesa, o cliente já está sendo atendido).
    const awaitingPayment = Boolean(pixProvider && payment === 'pix' && fulfillment !== 'table' && total > 0);
    const status = scheduledFor || awaitingPayment ? 'waiting' : initialStorefrontOrderStatus(resolved.settings);
    const order: StorefrontOrder = {
      id: randomUUID(),
      publicToken: randomUUID().replace(/-/g, ''),
      businessId,
      orderNumber,
      ...(ticketNumber ? { ticketNumber } : {}),
      ...(customerOrderCount ? { customerOrderCount } : {}),
      ...(customerSince ? { customerSince } : {}),
      source,
      externalId,
      ...(doApp ? { marketplace: true, commissionPercent: percentualDoApp } : {}),
      customerName,
      customerPhone,
      fulfillment,
      tableNumber,
      address,
      zoneId: quote.zoneId,
      // Por enquanto toda entrega é da própria loja (a rede de entregadores entra na fase 3).
      ...(fulfillment === 'delivery' ? { deliveryMode: 'own' as const, platformMargin: 0 } : {}),
      items,
      subtotal,
      deliveryFee: quote.fee,
      ...(quote.campanha ? { campanhaFrete: quote.campanha } : {}),
      ...(gorjeta ? { gorjeta } : {}),
      total,
      couponCode: coupon?.code,
      discount: discount || undefined,
      discountKind: coupon?.kind,
      cashbackUsed: cashbackUsed || undefined,
      checkoutId: text(input.checkoutId, 64) || undefined,
      scheduledFor,
      payment,
      pixOnline: payment === 'pix' && (resolved.settings.pix?.enabled || pixProvider) ? true : undefined,
      awaitingPayment: awaitingPayment || undefined,
      changeFor,
      note: text(input.note, 500) || undefined,
      // Consentimento para ofertas no WhatsApp (a caixinha do checkout, desmarcada por padrão).
      marketingOptIn: input.marketingOptIn === true ? true : undefined,
      ...(social ? { socialOrigin: social.network, ...(social.ad ? { socialAd: true } : {}) } : {}),
      status,
      acceptedAt: status === 'preparing' ? now.toISOString() : undefined,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      // Gravado junto com o pedido: se o servidor cair antes de terminar as etapas seguintes, a marca fica.
      effectsPending: true
    };
    return { items: [...orders, order], result: { order, created: true } };
  });
  if (!outcome) return { status: 500, error: 'Não foi possível criar o pedido.' };
  if ('error' in outcome) return { status: 422, error: outcome.error };
  if (!outcome.created) return outcome;
  const created = outcome.order;
  rememberOrderToken(created);
  // O pedido já vale: uma falha daqui em diante não pode dizer ao cliente que deu errado (ele pediria de novo).
  try {
    await completeOrderEffects(resolved.business, created);
  } catch (error) {
    void reportServerError(error, `etapas do pedido ${created.orderNumber}`);
  }
  publishLiveEvent(businessId, 'orders');
  // Pedido novo aumenta a fila: o freio automático confere se a cozinha passou do limite.
  void checkRush(businessId).catch((error) => reportServerError(error, 'freio automático da cozinha'));
  return { order: { ...created, effectsPending: undefined }, created: true };
}

const clearOrderEffects = (orderId: string) =>
  mutateCollection<StorefrontOrder, true>('storefront-orders', (orders) => {
    const index = orders.findIndex((item) => item.id === orderId);
    if (index < 0 || !orders[index].effectsPending) return null;
    const next = [...orders];
    next[index] = { ...orders[index], effectsPending: undefined };
    return { items: next, result: true };
  });

/** Etapas depois de gravar o pedido. Todas podem ser refeitas sem contar nada duas vezes. */
async function completeOrderEffects(business: Business, order: StorefrontOrder) {
  if (order.checkoutId) await markCheckoutConverted(order);
  await recordOrderEffects(order);
  await applyOrderEffects(business, order);
  // Cobrança Pix no gateway da loja. Se o provedor falhar, o pedido continua valendo: o
  // acompanhamento mostra o Pix estático (se houver chave) ou a opção de tentar de novo.
  if (order.payment === 'pix' && activePixProvider(await gatewaySettingsFor(order.businessId)))
    await ensurePixCharge(order, { storeName: business.name }).catch(() => undefined);
  await clearOrderEffects(order.id);
}

/** Espera antes de considerar perdidas as etapas de um pedido: dá tempo de a criação em andamento terminar. */
export const EFFECTS_RETRY_AFTER_MS = 2 * 60_000;
/** Depois disso a falha não vai se resolver sozinha: para de tentar e fica registrada para o administrador. */
export const EFFECTS_GIVE_UP_AFTER_MS = 24 * 3_600_000;

/** Conclui as etapas dos pedidos que ficaram pela metade (servidor reiniciou ou algo falhou). */
export async function retryPendingOrderEffects(now = Date.now()) {
  const pending = (await readCollection<StorefrontOrder>('storefront-orders')).filter(
    (order) => order.effectsPending && now - Date.parse(order.createdAt) >= EFFECTS_RETRY_AFTER_MS
  );
  if (!pending.length) return;
  const businesses = await readCollection<Business>('businesses');
  for (const order of pending) {
    const business = businesses.find((item) => item.id === order.businessId);
    try {
      if (!business || now - Date.parse(order.createdAt) >= EFFECTS_GIVE_UP_AFTER_MS) {
        await clearOrderEffects(order.id);
        void reportServerError(
          new Error('As etapas seguintes do pedido não terminaram em 24 horas.'),
          `etapas do pedido ${order.orderNumber}`
        );
        continue;
      }
      await completeOrderEffects(business, order);
      publishLiveEvent(order.businessId, 'orders');
    } catch (error) {
      void reportServerError(error, `etapas do pedido ${order.orderNumber}`);
    }
  }
}

let orderEffectsTimer: ReturnType<typeof setInterval> | undefined;
let orderEffectsRunning = false;

export function startOrderEffectsWorker() {
  if (orderEffectsTimer) return;
  orderEffectsTimer = setInterval(() => {
    if (orderEffectsRunning) return;
    orderEffectsRunning = true;
    retryPendingOrderEffects()
      .catch((error) => void reportServerError(error, 'etapas pendentes dos pedidos'))
      .finally(() => {
        orderEffectsRunning = false;
      });
  }, 60_000);
  orderEffectsTimer.unref();
}

router.post(
  '/public/:slug/orders',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`${req.ip}:${req.params.slug}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const result = await createStorefrontOrder(resolved, req.body ?? {});
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    res.status(201).json(result.order);
  })
);

/** Pedidos do mesmo cliente (telefone com ou sem 55) nesta loja. */
function customerOrders(orders: StorefrontOrder[], businessId: string, phone: string) {
  const key = phoneKey(phone);
  if (key.length < 10) return [];
  return orders.filter((order) => order.businessId === businessId && phoneKey(order.customerPhone) === key);
}

/** O checkout que virou pedido sai da lista do recuperador de vendas. */
async function markCheckoutConverted(order: StorefrontOrder) {
  await mutateCollection<AbandonedCheckout, undefined>('abandoned-checkouts', (items) => {
    const index = items.findIndex(
      (item) => item.businessId === order.businessId && item.checkoutId === order.checkoutId
    );
    if (index < 0) return null;
    const next = [...items];
    next[index] = {
      ...items[index],
      status: 'converted',
      convertedOrderNumber: order.orderNumber,
      updatedAt: new Date().toISOString()
    };
    return { items: next, result: undefined };
  });
}

/** Saldo de cashback do cliente no checkout. Só informa o valor; o uso é conferido ao criar o pedido. */
router.post(
  '/public/:slug/cashback',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`cashback:${req.ip}:${req.params.slug}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const config = cashbackConfig(resolved.settings);
    if (!config.enabled) return res.json({ enabled: false, balance: 0, nextExpiry: null });
    const phone = text(req.body?.customerPhone, 24);
    // Sem o passe (código confirmado), o saldo não aparece: ninguém descobre o saldo de outra pessoa pelo telefone.
    if (!cashbackPassValid(resolved.business.id, phone, req.body?.pass))
      return res.json({
        enabled: true,
        verified: false,
        canVerify: await cashbackCodeAvailable(resolved.business.id),
        balance: 0,
        nextExpiry: null
      });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', resolved.business.id);
    res.json({
      enabled: true,
      verified: true,
      ...cashbackBalance(customerOrders(orders, resolved.business.id, phone))
    });
  })
);

/** Manda o código do cashback para o WhatsApp do checkout. */
router.post(
  '/public/:slug/cashback/code',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`cashback-codigo:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    if (!cashbackConfig(resolved.settings).enabled)
      return res.status(409).json({ message: 'Esta loja não usa cashback.' });
    try {
      res.json(await requestCashbackCode(resolved.business, text(req.body?.customerPhone, 24)));
    } catch (error) {
      if (error instanceof CashbackCodeError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  })
);

/** Confere o código e devolve o passe e o saldo. */
router.post(
  '/public/:slug/cashback/confirm',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`cashback-confirma:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const phone = text(req.body?.customerPhone, 24);
    try {
      const { pass, expiresAt } = await confirmCashbackCode(resolved.business.id, phone, req.body?.code);
      const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', resolved.business.id);
      res.json({
        pass,
        expiresAt,
        enabled: true,
        verified: true,
        ...cashbackBalance(customerOrders(orders, resolved.business.id, phone))
      });
    } catch (error) {
      if (error instanceof CashbackCodeError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  })
);

/**
 * Checkout em andamento no cardápio digital (recuperador de vendas). O navegador
 * envia nome, WhatsApp e itens enquanto o cliente preenche; se ele não finalizar,
 * a loja vê o pedido abandonado e pode chamá-lo.
 */
router.post(
  '/public/:slug/checkouts',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`checkout:${req.ip}:${req.params.slug}`))
      return res.status(429).json({ message: 'Muitas tentativas.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const checkoutId = text(req.body?.checkoutId, 64);
    const customerName = text(req.body?.customerName, 80);
    const customerPhone = text(req.body?.customerPhone, 24);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(checkoutId) || customerName.length < 2 || phoneKey(customerPhone).length < 10)
      return res.status(400).json({ message: 'Checkout incompleto.' });
    // O recuperador de vendas é do plano CRM: sem ele, nada é guardado.
    if (!resolved.features.includes('crm')) return res.status(204).end();
    const catalog = await liveCatalog(resolved.business.id);
    const requested = Array.isArray(req.body?.items)
      ? (req.body.items.slice(0, 60) as { productId?: unknown; quantity?: unknown; options?: unknown }[])
      : [];
    const items = requested.flatMap((requestedItem) => {
      const product = catalog.find((item) => item.id === requestedItem.productId);
      const quantity = Math.floor(amount(requestedItem.quantity));
      if (!product || quantity < 1 || quantity > 50) return [];
      const chosen = resolveSelection(product, requestedItem.options);
      return [
        {
          productId: product.id,
          name: product.name,
          quantity,
          unitPrice: 'error' in chosen ? product.price : chosen.unitPrice
        }
      ];
    });
    if (!items.length) return res.status(400).json({ message: 'Carrinho vazio.' });
    const subtotal = Math.round(items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) * 100) / 100;
    const now = new Date().toISOString();
    await mutateCollection<AbandonedCheckout, undefined>('abandoned-checkouts', (all) => {
      const index = all.findIndex((item) => item.businessId === resolved.business.id && item.checkoutId === checkoutId);
      if (index >= 0 && all[index].status === 'converted') return null;
      // Mantém só os últimos 30 dias de checkouts.
      const recent = all.filter((item) => Date.now() - Date.parse(item.updatedAt) < 30 * 86_400_000);
      const before = index >= 0 ? all[index] : undefined;
      const checkout: AbandonedCheckout = {
        id: before?.id ?? randomUUID(),
        businessId: resolved.business.id,
        checkoutId,
        customerName,
        customerPhone,
        items,
        subtotal,
        fulfillment: req.body?.fulfillment === 'pickup' ? 'pickup' : 'delivery',
        status: before?.status ?? 'open',
        contactedAt: before?.contactedAt,
        createdAt: before?.createdAt ?? now,
        updatedAt: now
      };
      return { items: [...recent.filter((item) => item.id !== checkout.id), checkout], result: undefined };
    });
    res.status(204).end();
  })
);

/**
 * Token público → id do pedido. O acompanhamento consulta a cada 10 segundos: depois da primeira vez
 * a busca vai direto pelo id, sem ler os pedidos de todas as lojas. O token nunca muda, mas é sempre
 * conferido no pedido lido, então um registro velho no mapa nunca devolve o pedido errado.
 */
const orderIdByToken = new Map<string, string>();
const ORDER_TOKENS_KEPT = 50_000;

function rememberOrderToken(order: Pick<StorefrontOrder, 'id' | 'publicToken'>) {
  if (!order.publicToken) return;
  if (orderIdByToken.size >= ORDER_TOKENS_KEPT) orderIdByToken.clear();
  orderIdByToken.set(order.publicToken, order.id);
}

export const findByToken = async (token: string) => {
  const knownId = orderIdByToken.get(token);
  if (knownId) {
    const order = await findOne<StorefrontOrder>('storefront-orders', knownId);
    if (order?.publicToken === token) return order;
    orderIdByToken.delete(token);
  }
  const order = (await readCollection<StorefrontOrder>('storefront-orders')).find((item) => item.publicToken === token);
  if (order) rememberOrderToken(order);
  return order;
};

/** Chave pública do Web Push (aviso no celular do cliente). Fora de /public/:slug para não confundir com uma loja. */
router.get(
  '/push/key',
  wrap(async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({ publicKey: (await vapidKeys()).publicKey });
  })
);

/** Liga o aviso no celular para o pedido (quem tem o link de acompanhamento). */
router.post(
  '/public/orders/:token/push',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`push:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const order = await findByToken(String(req.params.token));
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    if (order.status === 'finished' || order.status === 'cancelled')
      return res.status(409).json({ message: 'Este pedido já terminou.' });
    const subscription = validSubscription(req.body?.subscription);
    if (!subscription) return res.status(400).json({ message: 'Este navegador não aceitou o aviso.' });
    if (!(await subscribeOrder(order, subscription)))
      return res.status(429).json({ message: 'Aparelhos demais avisados neste pedido.' });
    res.status(201).json({ ok: true });
  })
);

router.delete(
  '/public/orders/:token/push',
  wrap(async (req, res) => {
    const order = await findByToken(String(req.params.token));
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    if (typeof req.body?.endpoint === 'string') await unsubscribeOrder(order, req.body.endpoint);
    res.json({ ok: true });
  })
);

router.get(
  '/public/orders/:token',
  wrap(async (req, res) => {
    let order = await findByToken(String(req.params.token));
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    const [settings] = await readCollectionBy<StorefrontSettings>(
      'storefront-settings',
      'businessId',
      order.businessId
    );
    // O endereço do cardápio da loja: o "Pedir de novo" leva o cliente de volta para ele.
    const [business] = await readCollectionBy<Business>('businesses', 'id', order.businessId);
    const storeSlug = settings?.slug || (business ? publicSlug(business) : undefined);
    // Telefone da loja para o cliente falar com ela.
    const digits = String(business?.whatsapp || '').replace(/\D/g, '');
    const storeWhatsapp =
      digits.length === 10 || digits.length === 11 ? `55${digits}` : digits.length >= 12 ? digits : '';
    // Pix automático: reconsulta o provedor (no máximo a cada 20 s) como reserva caso o webhook não chegue.
    const charge = order.payment === 'pix' ? await pixChargeForOrder(order).catch(() => undefined) : undefined;
    if (charge?.status === 'paid' && !order.paidAt) order = (await findByToken(String(req.params.token))) ?? order;
    const pixCharge = charge && !order.paidAt && order.status !== 'cancelled' ? publicPixCharge(charge) : undefined;
    // Pedido editado depois do Pix: o valor antigo não vale, o cliente gera outro.
    if (pixCharge && pixCharge.status === 'pending' && toCents(pixCharge.amount) !== toCents(order.total))
      Object.assign(pixCharge, { status: 'expired', code: undefined });
    const pixAutomatic =
      order.payment === 'pix' && !order.paidAt && order.status !== 'cancelled' && !order.totalPending && order.total > 0
        ? activePixProvider(await gatewaySettingsFor(order.businessId))
        : null;
    // Pix estático da loja: quando não há gateway, ou como reserva se o gateway falhou.
    const staticPix = !pixCharge || pixCharge.status === 'failed' ? pixFor(order, settings) : undefined;
    res.json({
      ...order,
      pix: staticPix,
      pixCharge,
      storeSlug,
      storeWhatsapp: storeWhatsapp || undefined,
      // Entregador em rota com a página aberta: o cliente vê onde ele está.
      courierLocation: await courierLocationFor(order),
      esperaNaPorta: await esperaNaPortaDe(order),
      pixAutomatic: pixAutomatic ? { provider: pixAutomatic } : undefined
    });
  })
);

/** Gera o Pix automático de novo (o anterior expirou ou o provedor falhou). Um Pix válido nunca é trocado. */
router.post(
  '/public/orders/:token/pix-charge',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`pixcharge:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto.' });
    const order = await findByToken(String(req.params.token));
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    const business = (await readCollection<Business>('businesses')).find((item) => item.id === order.businessId);
    const outcome = await ensurePixCharge(order, { renew: true, storeName: business?.name });
    if ('error' in outcome)
      return res.status(outcome.code === 'provider_failed' ? 502 : 409).json({
        message:
          outcome.code === 'provider_failed'
            ? 'Não foi possível gerar o Pix agora. Tente de novo em instantes ou fale com a loja.'
            : outcome.error,
        code: outcome.code
      });
    res.json(publicPixCharge(outcome.charge));
  })
);

/**
 * Entregador da rede no endereço esperando o cliente (o "Cliente não atende" começou e ainda não tirou a foto): o
 * acompanhamento mostra até quando o cliente pode descer. Import na hora: o despacho também usa este arquivo.
 */
async function esperaNaPortaDe(order: StorefrontOrder) {
  if (order.deliveryMode !== 'network' || order.status !== 'delivery') return undefined;
  const { chamadaDoPedido } = await import('../services/despachoRede');
  const chamada = await chamadaDoPedido(order.id);
  if (!chamada?.ausente || chamada.ausente.fotoEm) return undefined;
  const { ESPERA_CLIENTE_AUSENTE_MS } = await import('../../src/utils/despachoRede');
  return {
    desde: chamada.ausente.iniciadoEm,
    ate: new Date(Date.parse(chamada.ausente.iniciadoEm) + ESPERA_CLIENTE_AUSENTE_MS).toISOString()
  };
}

/**
 * Checkout: o telefone tem recusas ou ausências recentes? Devolve só o aviso e se a entrega precisa de Pix antes
 * (sem contar quantas foram nem em que loja).
 */
router.post(
  '/public/regra-da-porta',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`porta:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto.' });
    const telefone = typeof req.body?.telefone === 'string' ? req.body.telefone.slice(0, 30) : '';
    const regra = regraDaPorta(ocorrenciasNaPorta(await readCollection<StorefrontOrder>('storefront-orders'), telefone));
    res.json({
      ...regra,
      pixAntecipado: pixOnlineAtivo(),
      mensagem: regra.soPix ? MENSAGEM_SO_PIX : regra.aviso ? MENSAGEM_DE_AVISO : undefined
    });
  })
);

/** Pix do pedido (valor e número), só para pedido em Pix ainda não pago nem cancelado. */
function pixFor(order: StorefrontOrder, settings: StorefrontSettings | undefined) {
  const pix = settings?.pix;
  if (
    !pixOnlineAtivo() ||
    !pix?.enabled ||
    !pix.key ||
    order.payment !== 'pix' ||
    order.paidAt ||
    order.status === 'cancelled' ||
    order.totalPending ||
    order.total <= 0
  )
    return undefined;
  return {
    code: pixPayload({
      key: pix.key,
      name: pix.receiverName,
      city: pix.city,
      amount: order.total,
      txid: `PEDIDO${order.orderNumber}`
    }),
    receiver: pix.receiverName,
    key: pix.key,
    amount: order.total
  };
}

/** O cliente avisa que pagou o Pix: a loja confere no banco e confirma. */
router.post(
  '/public/orders/:token/pix-paid',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`pix:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto.' });
    const updated = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
      const index = orders.findIndex((item) => item.publicToken === req.params.token);
      if (index < 0 || orders[index].payment !== 'pix' || orders[index].paidAt || orders[index].status === 'cancelled')
        return null;
      const next = [...orders];
      next[index] = { ...orders[index], pixClaimedAt: orders[index].pixClaimedAt ?? new Date().toISOString() };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Pedido não encontrado, já pago ou cancelado.' });
    publishLiveEvent(updated.businessId, 'orders');
    res.json({ ok: true });
  })
);

/** Avaliação do cliente, uma por pedido, depois que o pedido saiu ou foi concluído. */
router.post(
  '/public/orders/:token/review',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`avaliacao:${req.ip}`))
      return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
    const parsed = parseReview(req.body);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const outcome = await mutateCollection<
      StorefrontOrder,
      { order: StorefrontOrder } | { status: number; message: string }
    >('storefront-orders', (orders) => {
      const index = orders.findIndex((item) => item.publicToken === req.params.token);
      if (index < 0) return { items: orders, result: { status: 404, message: 'Pedido não encontrado.' } };
      const order = orders[index];
      if (order.review)
        return { items: orders, result: { status: 409, message: 'Este pedido já foi avaliado. Obrigado!' } };
      if (order.status !== 'delivery' && order.status !== 'finished')
        return {
          items: orders,
          result: { status: 409, message: 'Você poderá avaliar assim que o pedido sair para entrega ou for concluído.' }
        };
      const reviewed = { ...order, review: { ...parsed, createdAt: new Date().toISOString() } };
      const next = [...orders];
      next[index] = reviewed;
      return { items: next, result: { order: reviewed } };
    });
    if (!outcome) return res.status(500).json({ message: 'Não foi possível salvar a avaliação.' });
    if ('status' in outcome) return res.status(outcome.status).json({ message: outcome.message });
    publishLiveEvent(outcome.order.businessId, 'orders');
    res.status(201).json(outcome.order);
  })
);

/** Link do carrinho guardado (mensagem de carrinho abandonado): só os itens, sem nome nem telefone. */
router.get(
  '/public/:slug/checkouts/:checkoutId',
  wrap(async (req, res) => {
    if (!limitPublicRequest(`carrinho:${req.ip}`)) return res.status(429).json({ message: 'Muitas tentativas.' });
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved) return res.status(404).json({ message: 'Cardápio não encontrado.' });
    const checkout = (
      await readCollectionBy<AbandonedCheckout>('abandoned-checkouts', 'businessId', resolved.business.id)
    ).find((item) => item.checkoutId === String(req.params.checkoutId) && item.status !== 'converted');
    if (!checkout) return res.status(404).json({ message: 'Esse carrinho não está mais guardado.' });
    res.json({ items: checkout.items.map((item) => ({ productId: item.productId, quantity: item.quantity })) });
  })
);

/** Aberturas e adições do cardápio digital: até 300 avisos a cada 15 minutos por IP (o cardápio manda em lotes). */
const menuEventsByIp = new AttemptLimiter(300, 15 * 60_000);
/** Dias de contagem guardados por loja (o relatório olha no máximo 90). */
const MENU_STATS_DAYS = 120;

/**
 * Cardápio digital: o cliente abriu ou adicionou produtos. Só conta (nada pessoal é gravado): por produto, por dia.
 * Alimenta o Relatório do cardápio ("muita gente abre e pouca gente pede").
 */
router.post(
  '/public/:slug/events',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    if (menuEventsByIp.blockedFor(ipKey)) return res.status(204).end();
    menuEventsByIp.record(ipKey);
    const resolved = await resolvePublicStore(String(req.params.slug));
    if (!resolved) return res.status(204).end();
    const catalog = new Set((await liveCatalog(resolved.business.id)).map((product) => product.id));
    const rawEvents: Record<string, unknown>[] = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    const events: { productId: string; type: 'views' | 'adds' }[] = rawEvents.flatMap(
      (raw: Record<string, unknown>) => {
        const productId = text(raw?.productId, 100);
        const type = raw?.type === 'add' ? 'adds' : raw?.type === 'view' ? 'views' : null;
        return type && catalog.has(productId) ? [{ productId, type: type as 'views' | 'adds' }] : [];
      }
    );
    if (!events.length) return res.status(204).end();
    const businessId = resolved.business.id;
    const day = menuStatsDay(new Date());
    const oldest = menuStatsDay(new Date(Date.now() - MENU_STATS_DAYS * 86_400_000));
    await mutateCollection<MenuStatsDay, undefined>('menu-stats', (items) => {
      const id = `${businessId}:${day}`;
      const current = items.find((item) => item.id === id) ?? { id, businessId, day, views: {}, adds: {} };
      const next = { ...current, views: { ...current.views }, adds: { ...current.adds } };
      for (const event of events) next[event.type][event.productId] = (next[event.type][event.productId] ?? 0) + 1;
      return {
        items: [
          ...items.filter((item) => item.id !== id && !(item.businessId === businessId && item.day < oldest)),
          next
        ],
        result: undefined
      };
    });
    res.status(204).end();
  })
);

router.use(requireAuth);

/** Relatório do cardápio: aberturas, adições, pedidos e faturamento por produto nos últimos 7, 30 ou 90 dias. */
router.get(
  '/menu-report',
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const firstDay = menuStatsDay(new Date(Date.now() - (days - 1) * 86_400_000));
    const stats = (await readCollectionBy<MenuStatsDay>('menu-stats', 'businessId', business.id)).filter(
      (item) => item.day >= firstDay
    );
    const products = await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id);
    res.json({
      days,
      tracked: stats.length > 0,
      rows: computeMenuReport(products, stats, await recentOrders(business.id, days))
    });
  })
);

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const settings = await settingsFor(business, true);
    const products = await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id);
    const delivery =
      (await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id))[0] ?? null;
    res.json({
      settings,
      products,
      delivery,
      categories: await menuCategories(business.id, products),
      optionLibrary: await optionLibraryFor(business.id)
    });
  })
);

/** Biblioteca de complementos da loja (listas usadas em vários produtos). */
async function optionLibraryFor(businessId: string) {
  return (await readCollectionBy<OptionLibraryGroup>('option-library', 'businessId', businessId)).map(
    ({ businessId: _businessId, ...group }) => group
  );
}

async function saveOptionLibrary(businessId: string, library: OptionLibraryGroup[]) {
  await mutateCollection<OptionLibraryGroup, undefined>('option-library', (items) => ({
    items: [
      ...items.filter((item) => item.businessId !== businessId),
      ...library.map((group) => ({ ...group, businessId }))
    ],
    result: undefined
  }));
}

/** Confere e grava os produtos do cardápio. Devolve os produtos gravados ou o erro para o painel. */
async function saveCatalog(
  req: AuthenticatedRequest,
  business: Business,
  /** Biblioteca nova (gestor de cardápio); sem ela, vale a já gravada. */
  library?: OptionLibraryGroup[]
): Promise<{ products: MenuProduct[] } | { status: number; message: string }> {
  if (!Array.isArray(req.body?.products) || req.body.products.length > 250)
    return { status: 400, message: 'Catálogo inválido.' };
  const parsed: MenuProduct[] = req.body.products.map((item: Record<string, unknown>) => {
    const schedule = sanitizeSchedule(item.schedule);
    const pizza = sanitizeProductPizza(item.pizza, randomUUID);
    return {
      id: text(item.id, 100) || randomUUID(),
      businessId: business.id,
      name: text(item.name, 100),
      description: text(item.description, 500),
      category: text(item.category, 80),
      price: amount(item.price),
      available: item.available !== false,
      ...(item.soldOut === true ? { soldOut: true } : {}),
      ...(schedule ? { schedule } : {}),
      image: validImage(item.image),
      optionGroups: sanitizeOptionGroups(item.optionGroups, randomUUID),
      ...(pizza ? { pizza } : {})
    };
  });
  // Grupos ligados à biblioteca recebem as opções dela (com o preço da coluna de tamanho), e as pizzas
  // recebem tamanho, meio a meio, borda, complementos e adicionais montados delas mesmas.
  const products = compilePizzaMenu(applyOptionLibrary(parsed, library ?? (await optionLibraryFor(business.id))));
  // Preço base zero só com escolha obrigatória (ex.: o preço da pizza vem do tamanho).
  if (products.some((item) => !item.name || !item.category || (item.price <= 0 && !hasRequiredChoice(item))))
    return { status: 400, message: 'Preencha nome, categoria e preço de todos os produtos.' };
  // Cortar o texto da imagem a corromperia; o painel já reduz as fotos antes de enviar.
  if (
    req.body.products.some(
      (item: Record<string, unknown>) => typeof item.image === 'string' && item.image.length > MAX_PRODUCT_IMAGE_LENGTH
    )
  )
    return {
      status: 413,
      message: 'Uma das fotos é grande demais. Envie a foto de novo pelo gestor de cardápio para ela ser reduzida.'
    };
  const previousProducts = await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id);
  await mutateCollection<MenuProduct, undefined>('menu-products', (items) => ({
    items: [...items.filter((item) => item.businessId !== business.id), ...products],
    result: undefined
  }));
  await recordMenuChange(req, previousProducts, products);
  return { products };
}

/** Só os produtos (PDV, importação, telas antigas): as categorias salvas continuam como estão. */
router.put(
  '/catalog',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const saved = await saveCatalog(req, business);
    if ('status' in saved) return res.status(saved.status).json({ message: saved.message });
    res.json(saved.products);
  })
);

/** Mudança rápida de disponibilidade (gestor de pedidos): o que vier em `changes` vale para os produtos de `ids`. */
export function applyAvailability(
  products: MenuProduct[],
  businessId: string,
  ids: unknown,
  changes: unknown
): { products: MenuProduct[]; changed: number } | { status: number; message: string } {
  const wanted = new Set(
    Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string').slice(0, 500) : []
  );
  if (!wanted.size) return { status: 400, message: 'Escolha ao menos um produto.' };
  const body = (changes && typeof changes === 'object' ? changes : {}) as Record<string, unknown>;
  const soldOut = typeof body.soldOut === 'boolean' ? body.soldOut : undefined;
  const available = typeof body.available === 'boolean' ? body.available : undefined;
  if (soldOut === undefined && available === undefined) return { status: 400, message: 'Nada para mudar.' };
  let changed = 0;
  const next = products.map((product) => {
    if (product.businessId !== businessId || !wanted.has(product.id)) return product;
    changed++;
    const updated: MenuProduct = { ...product };
    if (available !== undefined) updated.available = available;
    if (soldOut === true) updated.soldOut = true;
    if (soldOut === false) delete updated.soldOut;
    return updated;
  });
  if (!changed) return { status: 404, message: 'Produto não encontrado.' };
  return { products: next, changed };
}

router.patch(
  '/products/availability',
  requirePermission('menu', 'orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const before = await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id);
    const outcome = await mutateCollection<MenuProduct, { status: number; message: string } | { changed: number }>(
      'menu-products',
      (items) => {
        const result = applyAvailability(items, business.id, req.body?.ids, req.body);
        if ('status' in result) return { items, result };
        return { items: result.products, result: { changed: result.changed } };
      }
    );
    if (outcome && 'status' in outcome) return res.status(outcome.status).json({ message: outcome.message });
    const after = await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id);
    await recordMenuChange(req, before, after);
    res.json(after);
  })
);

/** Produtos e categorias juntos (gestor de cardápio): renomear uma categoria muda os dois de uma vez. */
router.put(
  '/menu',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!Array.isArray(req.body?.categories)) return res.status(400).json({ message: 'Categorias inválidas.' });
    const previousCategories = await menuCategories(
      business.id,
      await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
    );
    // Biblioteca de complementos: vem junto quando o gestor mexeu nela.
    const library = Array.isArray(req.body?.optionLibrary)
      ? sanitizeOptionLibrary(req.body.optionLibrary, randomUUID)
      : undefined;
    const saved = await saveCatalog(req, business, library);
    if ('status' in saved) return res.status(saved.status).json({ message: saved.message });
    if (library) await saveOptionLibrary(business.id, library);
    const categories = await saveMenuCategories(business.id, req.body.categories, saved.products);
    await recordCategoryChange(req, previousCategories, categories);
    res.json({
      products: saved.products,
      categories,
      optionLibrary: library ?? (await optionLibraryFor(business.id))
    });
  })
);

/** Só o endereço da loja (Conta → Perfil mostra e leva para Áreas de entrega para trocar). */
router.get(
  '/delivery',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [delivery] = await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id);
    res.json({ address: delivery?.address ?? null });
  })
);

router.put(
  '/delivery',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const rawZones = Array.isArray(req.body?.zones) ? (req.body.zones.slice(0, 50) as Record<string, unknown>[]) : [];
    const zones: DeliveryZone[] = rawZones.map((zone, index) => ({
      id: text(zone.id, 100) || randomUUID(),
      name: text(zone.name, 80) || `Área ${index + 1}`,
      center: validPoint(zone.center) ? zone.center : [0, 0],
      radiusKm: amount(zone.radiusKm),
      fee: amount(zone.fee),
      minimumOrder: amount(zone.minimumOrder),
      active: zone.active !== false,
      color: text(zone.color, 20) || '#b80c00',
      points: Array.isArray(zone.points) ? zone.points.filter(validPoint).slice(0, 200) : undefined,
      priority: Math.min(99, Math.max(0, Math.round(Number(zone.priority) || 0)))
    }));
    const address =
      req.body?.address && validPoint(req.body.address.center)
        ? { ...req.body.address, center: req.body.address.center }
        : null;
    const [previous] = await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id);
    const delivery: StorefrontDelivery = {
      id: business.id,
      businessId: business.id,
      address,
      zones,
      // Raio geral: até 50 km; a taxa dele vale para quem está no raio e fora das regiões.
      // Quem salva só as regiões não manda o raio: continua o que estava.
      maxRadiusKm: Math.min(50, Math.round(amount(req.body?.maxRadiusKm, previous?.maxRadiusKm ?? 0) * 10) / 10),
      radiusFee: amount(req.body?.radiusFee, previous?.radiusFee ?? 0),
      updatedAt: new Date().toISOString()
    };
    await mutateCollection<StorefrontDelivery, undefined>('storefront-delivery', (items) => ({
      items: [...items.filter((item) => item.businessId !== business.id), delivery],
      result: undefined
    }));
    await recordActivity(
      req,
      'settings.delivery',
      `${zones.filter((zone) => zone.active).length} de ${zones.length} áreas de entrega ativas`
    );
    res.json(delivery);
  })
);

/** Campos do cashback enviados pelo painel; os que não vieram continuam como estavam. */
function cashbackSettings(
  body: Record<string, unknown> | undefined,
  previous: StorefrontSettings
): Pick<StorefrontSettings, 'cashbackEnabled' | 'cashbackPercent' | 'cashbackMinimumOrder' | 'cashbackValidityDays'> {
  const input = body ?? {};
  const percent =
    typeof input.cashbackPercent === 'number' && Number.isFinite(input.cashbackPercent)
      ? Math.min(50, Math.max(0.5, Math.round(input.cashbackPercent * 10) / 10))
      : previous.cashbackPercent;
  const days =
    typeof input.cashbackValidityDays === 'number' && Number.isFinite(input.cashbackValidityDays)
      ? Math.min(365, Math.max(7, Math.round(input.cashbackValidityDays)))
      : previous.cashbackValidityDays;
  return {
    cashbackEnabled: typeof input.cashbackEnabled === 'boolean' ? input.cashbackEnabled : previous.cashbackEnabled,
    cashbackPercent: percent,
    cashbackMinimumOrder:
      input.cashbackMinimumOrder === undefined
        ? previous.cashbackMinimumOrder
        : amount(input.cashbackMinimumOrder, previous.cashbackMinimumOrder ?? 0),
    cashbackValidityDays: days
  };
}

/** Liga/desliga vindo do painel: só verdadeiro ou falso valem; qualquer outra coisa ("false", 0, null) mantém o que estava. */
const flag = (value: unknown, previous: boolean) => (typeof value === 'boolean' ? value : previous);

/** Pix da loja: chave válida, nome (até 25) e cidade (até 15) como aparecem no app do banco. */
function parsePixSettings(
  value: unknown,
  previous: StorefrontSettings['pix']
): { value: StorefrontSettings['pix'] } | { error: string } {
  if (value === undefined) return { value: previous };
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const enabled = input.enabled === true;
  const key = normalizePixKey(text(input.key, 120));
  const receiverName = text(input.receiverName, 25);
  const city = text(input.city, 15);
  if (enabled && !key) return { error: 'Informe uma chave Pix válida: CPF, CNPJ, e-mail, celular ou chave aleatória.' };
  if (enabled && (receiverName.length < 2 || city.length < 2))
    return { error: 'Informe o nome de quem recebe e a cidade, como aparecem no app do banco.' };
  return { value: { enabled, key: key?.key ?? '', keyType: key?.type ?? 'random', receiverName, city } };
}

/** Situação do prazo agora: a regra, a fila da cozinha, o prazo calculado e a pausa automática em andamento. */
router.get(
  '/settings/rush',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const settings = await settingsFor(business);
    const rush = settings.rush ?? DEFAULT_RUSH;
    const estimate = await estimateFor(business.id, { ...settings, rush: { ...rush, enabled: true } });
    res.json({
      rush,
      base: { delivery: settings.estimatedDeliveryMinutes, pickup: settings.estimatedPickupMinutes },
      estimate,
      pausedUntil: rushPaused(settings) ? settings.rushPause!.until : undefined
    });
  })
);

/** "Voltar a receber agora": encerra a pausa automática da cozinha cheia (cardápio e iFood). */
router.post(
  '/settings/rush/resume',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'orders', 'settings')))
      return res.status(403).json({ message: 'Seu usuário não pode reabrir a loja.', code: 'permission_required' });
    const ended = await endRushPause(business.id);
    if (ended) await recordActivity(req, 'settings.rushResume');
    res.json({ ended });
  })
);

/** Tempo de preparo do PDV: minutos inteiros de 5 a 180, com o mínimo nunca acima do máximo. */
export function sanitizePrepTimes(value: unknown): StorefrontSettings['prepTimes'] {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const minutes = (key: string, fallback: number) => {
    const parsed = Math.round(Number(input[key]));
    return Number.isFinite(parsed) ? Math.min(180, Math.max(5, parsed)) : fallback;
  };
  const counterMin = minutes('counterMin', 20);
  const deliveryMin = minutes('deliveryMin', 30);
  return {
    counterMin,
    counterMax: Math.max(counterMin, minutes('counterMax', 40)),
    deliveryMin,
    deliveryMax: Math.max(deliveryMin, minutes('deliveryMax', 90))
  };
}

router.put(
  '/settings',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    // Pausar a loja e o aceite automático são da operação; o resto (inclusive as regras do cashback) é configuração.
    const keys = Object.keys(req.body ?? {});
    const groups: Permission[][] = [];
    const operation = ['acceptingOrders', 'autoAcceptOrders', 'prepTimes'];
    if (keys.some((key) => operation.includes(key))) groups.push(['orders', 'settings']);
    if (keys.some((key) => key.startsWith('cashback'))) groups.push(['settings']);
    if (keys.some((key) => !operation.includes(key) && !key.startsWith('cashback'))) groups.push(['settings']);
    for (const needed of groups)
      if (!(await hasPermission(req.userId!, ...needed)))
        return res.status(403).json({
          message: 'Seu usuário não tem acesso a esta configuração. Peça ao dono do estabelecimento.',
          code: 'permission_required'
        });
    const previous = await settingsFor(business);
    const requested = text(req.body?.slug, 80) ? slugify(text(req.body.slug, 80)) : previous.slug;
    // Uma tela aberta antes da troca de nome manda o endereço antigo de volta: fica o atual (o automático do nome
    // novo). Com um endereço escolhido à mão, voltar a um anterior é uma escolha de verdade e vale.
    const slug =
      previous.previousSlugs?.includes(requested) && isAutomaticSlug(previous.slug, business)
        ? previous.slug
        : requested;
    const pixSettings = parsePixSettings(req.body?.pix, previous.pix);
    if ('error' in pixSettings) return res.status(400).json({ message: pixSettings.error });
    const duplicate = (await readCollection<StorefrontSettings>('storefront-settings')).some(
      (item) => (item.slug === slug || item.previousSlugs?.includes(slug)) && item.businessId !== business.id
    );
    if (duplicate) return res.status(409).json({ message: 'Este endereço público já está em uso.' });
    const settings: StorefrontSettings = {
      ...previous,
      slug,
      previousSlugs: slug === previous.slug ? previous.previousSlugs : withPreviousSlug(previous, slug),
      enabled: flag(req.body?.enabled, previous.enabled),
      acceptingOrders: flag(req.body?.acceptingOrders, previous.acceptingOrders),
      autoAcceptOrders:
        typeof req.body?.autoAcceptOrders === 'boolean'
          ? req.body.autoAcceptOrders
          : (previous.autoAcceptOrders ?? false),
      ticketNumbering:
        req.body?.ticketNumbering === 'daily' || req.body?.ticketNumbering === 'continuous'
          ? req.body.ticketNumbering
          : previous.ticketNumbering,
      deliveryEnabled: flag(req.body?.deliveryEnabled, previous.deliveryEnabled),
      pickupEnabled: flag(req.body?.pickupEnabled, previous.pickupEnabled),
      defaultDeliveryFee: amount(req.body?.defaultDeliveryFee, previous.defaultDeliveryFee),
      minimumOrder: amount(req.body?.minimumOrder, previous.minimumOrder),
      estimatedDeliveryMinutes: amount(req.body?.estimatedDeliveryMinutes, previous.estimatedDeliveryMinutes),
      estimatedPickupMinutes: amount(req.body?.estimatedPickupMinutes, previous.estimatedPickupMinutes),
      rush: req.body?.rush === undefined ? previous.rush : sanitizeRush(req.body.rush, previous.rush ?? DEFAULT_RUSH),
      ...cashbackSettings(req.body, previous),
      openingHours: sanitizeOpeningHours(req.body?.openingHours, previous.openingHours),
      appearance: sanitizeAppearance(req.body?.appearance, previous.appearance),
      highlights: sanitizeHighlights(req.body?.highlights, previous.highlights),
      upsell: sanitizeUpsell(req.body?.upsell, previous.upsell),
      pix: pixSettings.value,
      paymentMethods:
        req.body?.paymentMethods === undefined
          ? previous.paymentMethods
          : sanitizePaymentMethods(req.body.paymentMethods, previous.paymentMethods),
      prepTimes: req.body?.prepTimes === undefined ? previous.prepTimes : sanitizePrepTimes(req.body.prepTimes),
      tableOrdering:
        req.body?.tableOrdering === undefined
          ? previous.tableOrdering
          : {
              enabled: req.body.tableOrdering?.enabled === true,
              tables: Math.min(200, Math.max(1, Math.floor(Number(req.body.tableOrdering?.tables) || 10)))
            },
      scheduling:
        req.body?.scheduling === undefined
          ? previous.scheduling
          : scheduleConfig({
              scheduling: {
                enabled: req.body.scheduling?.enabled === true,
                minLeadMinutes: Number(req.body.scheduling?.minLeadMinutes) || 60,
                maxDays: Number(req.body.scheduling?.maxDays) || 7
              }
            }),
      updatedAt: new Date().toISOString()
    };
    await mutateCollection<StorefrontSettings, undefined>('storefront-settings', (items) => ({
      items: [...items.filter((item) => item.businessId !== business.id), settings],
      result: undefined
    }));
    await recordSettingsChange(req, previous, settings);
    res.json(settings);
  })
);

/**
 * Canal de eventos (Server-Sent Events) do painel: avisa quando pedidos ou mensagens
 * do WhatsApp mudam, para o painel buscar na hora em vez de perguntar de tempos em tempos.
 * É lido com fetch (e não EventSource) porque a sessão vai no cabeçalho, não na URL.
 */
router.get(
  '/events',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Evita que um proxy (nginx) segure os avisos em buffer.
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    res.write('retry: 3000\n: conectado\n\n');

    const unsubscribe = subscribeLiveEvents(business.id, (event) => res.write(`event: ${event}\ndata: {}\n\n`));
    // Comentário periódico: mantém a conexão viva atrás de proxies e revela conexões quebradas.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), LIVE_HEARTBEAT_MS);
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  })
);

/**
 * PDV: quem é este telefone? Devolve o nome do perfil do WhatsApp (mensagens recebidas) ou, sem ele, o do último
 * pedido, o último endereço de entrega e o histórico do cliente (total gasto, endereços usados, último pedido). Compara os últimos 10 dígitos (com ou sem 55 e o 9 do celular).
 */
router.get(
  '/customer-lookup',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const digits = String(req.query.phone ?? '').replace(/\D/g, '');
    if (digits.length < 10) return res.json({});
    const tail = digits.slice(-8);
    const area = digits.replace(/^55/, '').slice(0, 2);
    const same = (other?: string) => {
      const value = String(other ?? '').replace(/\D/g, '');
      return value.length >= 10 && value.slice(-8) === tail && value.replace(/^55/, '').slice(0, 2) === area;
    };
    const [messages, orders] = await Promise.all([
      readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    const fromWhatsApp = messages
      .filter((message) => message.direction === 'incoming' && message.contactName && same(message.from))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const lastOrder = orders
      .filter((order) => same(order.customerPhone))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const history = customerHistory(lastOrder);
    res.json({
      name: fromWhatsApp?.contactName?.trim() || lastOrder[0]?.customerName || undefined,
      source: fromWhatsApp?.contactName ? 'whatsapp' : lastOrder[0] ? 'order' : undefined,
      orders: history.orders,
      address: history.addresses[0],
      history: history.orders ? history : undefined
    });
  })
);

router.get(
  '/orders',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const all = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    // O quadro só precisa dos pedidos em andamento e dos últimos encerrados; o histórico inteiro ficaria cada vez mais pesado.
    let closed = 0;
    const board = all.filter((order) =>
      order.status === 'finished' || order.status === 'cancelled' ? ++closed <= CLOSED_ORDERS_ON_BOARD : true
    );
    res.json(withCustomerSince(board, all));
  })
);

/**
 * Tempo de preparo inteligente: a sugestão de src/utils/linhaDoTempo calculada sobre todos os pedidos dos últimos
 * 14 dias (o quadro só tem os mais recentes). Grupo sem pedidos suficientes volta com 0 e samples abaixo do mínimo:
 * a tela mantém o tempo atual dele.
 */
router.get(
  '/prep-suggestion',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    const suggestion = suggestPrepTimes(orders, { counterMin: 0, counterMax: 0, deliveryMin: 0, deliveryMax: 0 });
    res.json({ suggestion, minSamples: MIN_SAMPLES });
  })
);

/** Início do dia do gestor: hoje × semana passada, mês × mês anterior e os últimos 7 dias (src/utils/inicioDoDia). */
router.get(
  '/inicio',
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(resumoDoInicio(await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)));
  })
);

/** Histórico: pedidos de um período, com busca, situação, tipo de entrega e o total vendido. */
router.get(
  '/orders/history',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const situacoes = ['todos', 'concluidos', 'cancelados', 'andamento'] as const;
    const tipos = ['todos', 'delivery', 'pickup', 'table'] as const;
    const situacao = situacoes.find((item) => item === req.query.situacao) ?? 'todos';
    const tipo = tipos.find((item) => item === req.query.tipo) ?? 'todos';
    const resultado = historicoDePedidos(
      await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      {
        de: String(req.query.de ?? ''),
        ate: String(req.query.ate ?? ''),
        busca: String(req.query.busca ?? '').slice(0, 80),
        situacao,
        tipo
      }
    );
    if ('erro' in resultado) return res.status(400).json({ message: resultado.erro });
    res.json(resultado);
  })
);

async function businessCatalog(businessId: string) {
  const products = await readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId);
  return products;
}

/** Marco de pedidos da loja, contando só os pedidos que valem: sem cancelados e sem os de valor a confirmar. */
router.get(
  '/milestone',
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const orders = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).filter(
      (order) => order.status !== 'cancelled' && !order.totalPending
    ).length;
    res.json({ orders, milestone: reachedMilestone(orders) });
  })
);

/**
 * "Limpar" a coluna de finalizados do quadro: os pedidos encerrados saem da fila em todos os computadores,
 * mas continuam gravados (histórico, CRM, relatórios, caixa e fiscal não mudam).
 */
router.post(
  '/orders/clear-finished',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const now = new Date().toISOString();
    const cleared = await mutateCollection<StorefrontOrder, number>('storefront-orders', (orders) => {
      let count = 0;
      const next = orders.map((order) => {
        if (
          order.businessId !== business.id ||
          order.boardClearedAt ||
          (order.status !== 'finished' && order.status !== 'cancelled')
        )
          return order;
        count++;
        return { ...order, boardClearedAt: now };
      });
      return count ? { items: next, result: count } : null;
    });
    if (cleared) publishLiveEvent(business.id, 'orders');
    res.json({ cleared: cleared ?? 0 });
  })
);

/** Pedido lançado no PDV ou importado do WhatsApp. */
router.post(
  '/orders',
  requirePermission('orders'),
  requireFeature('operations'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const source: OrderSource = req.body?.source === 'whatsapp' ? 'whatsapp' : 'pdv';
    const parsed = parseStaffOrder(req.body, await businessCatalog(business.id), {
      allowPendingTotal: source === 'whatsapp'
    });
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const externalId = text(req.body?.externalId, 120) || undefined;
    const status: StorefrontOrderStatus = req.body?.status === 'preparing' ? 'preparing' : 'waiting';
    const now = new Date().toISOString();
    // Pedido lançado no PDV sem internet (src/services/offlineOrders.ts): vale a hora em que foi feito,
    // para o caixa e os relatórios do dia, desde que seja das últimas 48 horas e não do futuro.
    const offlineAt =
      source === 'pdv' && externalId?.startsWith('offline:') ? Date.parse(String(req.body?.createdAt ?? '')) : NaN;
    const createdAt =
      Number.isFinite(offlineAt) && offlineAt <= Date.now() + 60_000 && Date.now() - offlineAt < 48 * 3_600_000
        ? new Date(offlineAt).toISOString()
        : now;

    const ticketSince = await ticketPeriodFor(business.id);
    const outcome = await mutateCollection<StorefrontOrder, { order: StorefrontOrder; created: boolean }>(
      'storefront-orders',
      (orders) => {
        // Dois computadores abertos podem ler a mesma mensagem do WhatsApp: o pedido é registrado uma vez só.
        const existing = externalId
          ? orders.find((item) => item.businessId === business.id && item.externalId === externalId)
          : undefined;
        if (existing) return { items: orders, result: { order: existing, created: false } };
        const order: StorefrontOrder = {
          ...parsed.value,
          id: randomUUID(),
          publicToken: randomUUID().replace(/-/g, ''),
          businessId: business.id,
          orderNumber: nextOrderNumber(orders, business.id),
          ...(() => {
            const ticketNumber = nextTicketNumber(orders, business.id, ticketSince);
            return ticketNumber ? { ticketNumber } : {};
          })(),
          ...(() => {
            const customerOrderCount = customerOrderCountFor(orders, business.id, parsed.value.customerPhone);
            const customerSince = customerSinceFor(orders, business.id, parsed.value.customerPhone);
            return {
              ...(customerOrderCount ? { customerOrderCount } : {}),
              ...(customerSince ? { customerSince } : {})
            };
          })(),
          source,
          externalId,
          status,
          acceptedAt: status === 'preparing' ? createdAt : undefined,
          createdAt,
          updatedAt: now
        };
        return { items: [...orders, order], result: { order, created: true } };
      }
    );
    if (!outcome) return res.status(500).json({ message: 'Não foi possível registrar o pedido.' });
    if (outcome.created) {
      try {
        await recordOrderEffects(outcome.order);
        await applyOrderEffects(business, outcome.order);
      } catch (error) {
        void reportServerError(error, `etapas do pedido ${outcome.order.orderNumber}`);
      }
      publishLiveEvent(business.id, 'orders');
      // Pedido do balcão ou do WhatsApp também enche a cozinha: o freio automático confere.
      void checkRush(business.id).catch((error) => reportServerError(error, 'freio automático da cozinha'));
    }
    res.status(outcome.created ? 201 : 200).json(outcome.order);
  })
);

/** Edição completa de um pedido (itens, cliente, entrega, pagamento), de qualquer origem. */
router.put(
  '/orders/:id',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseStaffOrder(req.body, await businessCatalog(business.id));
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const outcome = await mutateCollection<StorefrontOrder, { order: StorefrontOrder; previous: StorefrontOrder }>(
      'storefront-orders',
      (orders) => {
        const index = orders.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
        if (index < 0) return null;
        const previous = orders[index];
        // Endereço, mesa e troco da forma de atendimento anterior não valem mais depois da edição.
        const order: StorefrontOrder = {
          ...previous,
          address: undefined,
          addressText: undefined,
          tableNumber: undefined,
          zoneId: undefined,
          totalPending: undefined,
          changeFor: undefined,
          ...parsed.value,
          updatedAt: new Date().toISOString()
        };
        // O desconto do cupom e o cashback usado continuam valendo depois da edição feita pela equipe.
        const alreadyPaid = (previous.discount ?? 0) + (previous.cashbackUsed ?? 0);
        if (alreadyPaid) order.total = Math.max(0, Math.round((order.total - alreadyPaid) * 100) / 100);
        const next = [...orders];
        next[index] = order;
        return { items: next, result: { order, previous } };
      }
    );
    if (!outcome) return res.status(404).json({ message: 'Pedido não encontrado.' });
    await recordOrderEffects(outcome.order, outcome.previous);
    // Edição não muda de etapa: só acerta o estoque (itens trocados) sem avisar o cliente.
    await applyOrderEffects(business, outcome.order, { previousStatus: outcome.order.status, notify: false });
    publishLiveEvent(business.id, 'orders');
    res.json(outcome.order);
  })
);

router.patch(
  '/orders/:id',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    const status = req.body?.status as StorefrontOrderStatus;
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!orderStatuses.includes(status)) return res.status(400).json({ message: 'Situação do pedido inválida.' });
    const updated = await changeOrderStatus(business, String(req.params.id), status);
    if (!updated) return res.status(404).json({ message: 'Pedido não encontrado.' });
    res.json(updated);
  })
);

/**
 * Pagamento confirmado: o pedido deixa de esperar e, com o aceite automático ligado, vai para o preparo.
 * Agendado continua em "Novos" até perto da hora. Pode ser chamada de novo: só a primeira muda alguma coisa.
 */
export async function releasePaidOrder(orderId: string) {
  const released = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
    const index = orders.findIndex((item) => item.id === orderId);
    if (index < 0 || !orders[index].awaitingPayment || !orders[index].paidAt) return null;
    const next = [...orders];
    next[index] = { ...orders[index], awaitingPayment: undefined, updatedAt: new Date().toISOString() };
    return { items: next, result: next[index] };
  });
  if (!released) return null;
  const business = (await readCollectionBy<Business>('businesses', 'id', released.businessId))[0];
  if (!business) return released;
  publishLiveEvent(business.id, 'orders');
  const settings = await settingsFor(business);
  if (settings.autoAcceptOrders && released.status === 'waiting' && !released.scheduledFor)
    return (await changeOrderStatus(business, released.id, 'preparing')) ?? released;
  return released;
}

onOrderPaid((order) => releasePaidOrder(order.id).then(() => undefined));

/**
 * Muda a etapa do pedido com tudo o que vem junto: cashback (nasce ao concluir e some
 * se deixar de estar concluído), cancelamento desfeito ao reabrir, números do cliente
 * e aviso ao painel. Usada pelo painel e pelo link do entregador.
 */
export async function changeOrderStatus(
  business: Business,
  orderId: string,
  status: StorefrontOrderStatus,
  extra: (order: StorefrontOrder) => Partial<StorefrontOrder> | null = () => ({})
) {
  const features = await businessFeatures(business.id);
  const cashback = cashbackConfig(!CASHBACK_PAUSED && features.includes('crm') ? await settingsFor(business) : null);
  let previousStatus: StorefrontOrderStatus | undefined;
  const updated = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
    const index = orders.findIndex((item) => item.id === orderId && item.businessId === business.id);
    if (index < 0) return null;
    previousStatus = orders[index].status;
    const additions = extra(orders[index]);
    if (!additions) return null;
    const now = new Date().toISOString();
    const acceptedAt = orders[index].acceptedAt ?? (status === 'preparing' ? now : undefined);
    const order: StorefrontOrder = {
      ...orders[index],
      ...additions,
      status,
      acceptedAt,
      statusHistory: appendStatusStep(orders[index].statusHistory, status, now),
      updatedAt: now
    };
    // A equipe aceitou ou encerrou o pedido: ele não está mais esperando o pagamento para andar.
    if (status !== 'waiting') order.awaitingPayment = undefined;
    // Cancelado por aqui (e não pela tela de cancelamento): a hora do cancelamento também fica registrada.
    if (status === 'cancelled') order.cancelledAt ??= now;
    // Pedido reaberto volta para o quadro, mesmo que a coluna de finalizados tenha sido limpa.
    if (status !== 'finished' && status !== 'cancelled') order.boardClearedAt = undefined;
    // Reabrir um pedido cancelado apaga o cancelamento.
    if (status !== 'cancelled')
      Object.assign(order, {
        cancelReason: undefined,
        cancelMessage: undefined,
        cancelledAt: undefined,
        cancelNotifiedAt: undefined
      });
    // Cashback: o crédito nasce quando o pedido é concluído e some se ele deixar de estar concluído.
    // Pedido do iFood não gera cashback da loja: o cliente é do iFood e não tem telefone no cadastro.
    if (status === 'finished' && !order.cashbackEarned && order.source !== 'ifood') {
      const earning = cashbackEarning(order, cashback);
      if (earning)
        Object.assign(order, {
          cashbackEarned: earning.amount,
          cashbackEarnedAt: earning.earnedAt,
          cashbackExpiresAt: earning.expiresAt
        });
    } else if (status !== 'finished' && order.cashbackEarned) {
      Object.assign(order, { cashbackEarned: undefined, cashbackEarnedAt: undefined, cashbackExpiresAt: undefined });
    }
    const next = [...orders];
    next[index] = order;
    return { items: next, result: order };
  });
  if (!updated) return null;
  await mutateCollection<Order, undefined>('orders', (orders) => ({
    items: orders.map((item) => (item.id === updated.id ? { ...item, status: updated.status } : item)),
    result: undefined
  }));
  // Cancelar (ou desfazer o cancelamento) muda os números do cliente.
  await refreshCustomer(updated);
  // Pix automático: o aberto é cancelado no provedor e o já pago volta sozinho para o cliente.
  if (status === 'cancelled' && previousStatus !== 'cancelled')
    void settleCancelledOrderPayment(business.id, updated.id);
  publishLiveEvent(business.id, 'orders');
  // NFC-e automática ao finalizar (se ligada): em segundo plano, sem atrasar a resposta.
  if (status === 'finished') void autoIssueOnFinish(updated);
  // Estoque (baixa ao aceitar, devolução ao cancelar) e aviso ao cliente no WhatsApp: ver services/orderEffects.ts.
  await applyOrderEffects(business, updated, { previousStatus });
  // Integrações (ex.: iFood) são avisadas em segundo plano: uma plataforma fora do ar não trava o PDV.
  if (previousStatus && previousStatus !== status) notifyOrderChange({ order: updated, previousStatus });
  return updated;
}

/**
 * Cancela o pedido com um motivo e avisa o cliente. Com o WhatsApp oficial conectado,
 * a mensagem sai sozinha; sem ele, a resposta diz isso e o painel abre o WhatsApp
 * com a mensagem pronta para a equipe enviar.
 */
router.post(
  '/orders/:id/cancel',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const reason = req.body?.reason;
    if (!isCancelReason(reason)) return res.status(400).json({ message: 'Escolha o motivo do cancelamento.' });
    let previousStatus: StorefrontOrderStatus = 'waiting';
    const outcome = await mutateCollection<StorefrontOrder, StorefrontOrder | { message: string }>(
      'storefront-orders',
      (orders) => {
        const index = orders.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
        if (index < 0) return null;
        if (orders[index].status === 'cancelled')
          return { items: orders, result: { message: 'Este pedido já está cancelado.' } };
        previousStatus = orders[index].status;
        const now = new Date().toISOString();
        const message =
          text(req.body?.message, 1000) ||
          cancelMessage(reason, {
            customer: orders[index].customerName,
            orderNumber: orders[index].orderNumber,
            store: business.name
          });
        const order: StorefrontOrder = {
          ...orders[index],
          status: 'cancelled',
          awaitingPayment: undefined,
          cancelReason: reason,
          cancelMessage: message,
          cancelledAt: now,
          statusHistory: appendStatusStep(orders[index].statusHistory, 'cancelled', now),
          cancelNotifiedAt: undefined,
          cashbackEarned: undefined,
          cashbackEarnedAt: undefined,
          cashbackExpiresAt: undefined,
          updatedAt: now
        };
        const next = [...orders];
        next[index] = order;
        return { items: next, result: order };
      }
    );
    if (!outcome) return res.status(404).json({ message: 'Pedido não encontrado.' });
    if ('message' in outcome) return res.status(409).json({ message: outcome.message });
    let order = outcome;
    await mutateCollection<Order, undefined>('orders', (orders) => ({
      items: orders.map((item) => (item.id === order.id ? { ...item, status: 'cancelled' } : item)),
      result: undefined
    }));
    await refreshCustomer(order);
    // Pix automático: o aberto é cancelado no provedor e o já pago volta sozinho para o cliente.
    void settleCancelledOrderPayment(business.id, order.id);

    // O aviso ao cliente é o da própria tela de cancelamento (abaixo): aqui só o estoque volta e a atividade fica registrada.
    await applyOrderEffects(business, order, { notify: false });
    await recordActivity(req, 'order.cancel', `Pedido #${order.orderNumber} · ${cancelReasonLabel(reason)}`);
    // Pedido do iFood: o cancelamento vai para o iFood com o motivo escolhido (o iFood avisa o cliente).
    notifyOrderChange({
      order,
      previousStatus,
      cancellationCode: text(req.body?.ifoodCancellationCode, 10) || undefined
    });

    // Sem WhatsApp no sistema: o cliente vê o cancelamento e o motivo na tela de acompanhamento do pedido.
    const notification = 'skipped' as const;
    const notificationError: string | undefined = undefined;
    publishLiveEvent(business.id, 'orders');
    res.json({ order, notification, notificationError });
  })
);

/** A loja confirma que recebeu o pagamento (ou desfaz, se marcou por engano). */
router.patch(
  '/orders/:id/payment',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const paid = req.body?.paid === true;
    const updated = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
      const index = orders.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const next = [...orders];
      next[index] = { ...orders[index], paidAt: paid ? (orders[index].paidAt ?? new Date().toISOString()) : undefined };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Pedido não encontrado.' });
    publishLiveEvent(business.id, 'orders');
    // A equipe confirmou o pagamento à mão: vale como se o provedor tivesse avisado.
    res.json((paid && (await releasePaidOrder(updated.id))) || updated);
  })
);

/** Escolhe (ou tira, com courierId vazio) o entregador de um pedido de entrega. */
router.patch(
  '/orders/:id/courier',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const courierId = text(req.body?.courierId, 100);
    const courier = courierId
      ? (await readCollectionBy<Courier>('couriers', 'businessId', business.id)).find((item) => item.id === courierId)
      : undefined;
    if (courierId && !courier) return res.status(404).json({ message: 'Entregador não encontrado.' });
    // Entregador da rede: enquanto procura, escolher o motoboy próprio desiste da chamada; com alguém a caminho, não.
    const { chamadaDoPedido, cancelarChamada } = await import('../services/despachoRede');
    const chamada = await chamadaDoPedido(String(req.params.id));
    if (chamada?.businessId === business.id && chamada.situacao === 'aceita')
      return res
        .status(409)
        .json({ message: 'Um entregador da rede já aceitou esta entrega. Cancele a chamada antes de trocar.' });
    if (chamada?.businessId === business.id && chamada.situacao === 'procurando')
      await cancelarChamada(business.id, chamada.id);
    const outcome = await mutateCollection<StorefrontOrder, StorefrontOrder | { message: string }>(
      'storefront-orders',
      (orders) => {
        const index = orders.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
        if (index < 0) return null;
        if (orders[index].fulfillment !== 'delivery')
          return { items: orders, result: { message: 'Só pedidos de entrega têm entregador.' } };
        // Entrega própria: o repasse é o valor por entrega do motoboy, congelado agora; a plataforma não fica com nada.
        const order: StorefrontOrder = {
          ...orders[index],
          deliveryMode: orders[index].deliveryMode ?? 'own',
          courierPayout: courier
            ? orders[index].courierId === courier.id && orders[index].courierPayout !== undefined
              ? orders[index].courierPayout
              : courier.paymentPerDelivery
            : undefined,
          platformMargin: 0,
          courierId: courier?.id,
          courierName: courier?.name,
          courierPhone: courier?.phone || undefined,
          // Mesmo entregador ("mandar de novo"): a escolha continua a mesma, com o mesmo horário.
          courierAssignedAt: courier
            ? orders[index].courierId === courier.id
              ? (orders[index].courierAssignedAt ?? new Date().toISOString())
              : new Date().toISOString()
            : undefined,
          updatedAt: orders[index].updatedAt
        };
        const next = [...orders];
        next[index] = order;
        return { items: next, result: order };
      }
    );
    if (!outcome) return res.status(404).json({ message: 'Pedido não encontrado.' });
    if ('message' in outcome) return res.status(400).json({ message: outcome.message });
    publishLiveEvent(business.id, 'orders');
    // O entregador vê a entrega no link dele (a página atualiza sozinha).
    res.json(outcome);
  })
);

/** Avaliações dos clientes nos últimos `days` dias (padrão 30, até 365). */
router.get(
  '/reviews',
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const days = Math.min(365, Math.max(1, Math.floor(Number(req.query.days)) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    res.json(
      summarizeReviews(await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id), since)
    );
  })
);

export default router;
