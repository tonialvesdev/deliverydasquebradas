import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Business, Customer, DeliveryZone, MenuProduct, Order, PublicStorefront, StorefrontCustomerAddress, StorefrontDelivery, StorefrontOrder, StorefrontOrderStatus, StorefrontSettings, User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/jsonRepository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';
import { geocodeAddress } from '../services/geocoding';

const router = Router();
const orderStatuses: StorefrontOrderStatus[] = ['waiting', 'preparing', 'delivery', 'finished', 'cancelled'];
const requestWindows = new Map<string, number[]>();

const text = (value: unknown, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const amount = (value: unknown, fallback = 0) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
const slugify = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'delivery';
export const publicSlug = (business: Business) => `${slugify(business.name)}-${business.id.slice(0, 6).toLowerCase()}`;

const defaultProducts = (businessId: string): MenuProduct[] => [
  { id: 'frango-catupiry', businessId, name: 'Frango C/Catupiry', description: '', category: 'Pizzas tradicionais', price: 46.9, available: true },
  { id: 'combo-casal', businessId, name: 'Combo casal', description: 'Pizza média, bebida e acompanhamento', category: 'Combos', price: 74.9, available: true },
  { id: 'pizza-calabresa', businessId, name: 'Pizza Calabresa', description: 'Calabresa, cebola e azeitonas', category: 'Pizzas tradicionais', price: 49.9, available: true },
  { id: 'frango-especial', businessId, name: 'Frango especial', description: 'Frango, catupiry e milho', category: 'Pizzas especiais', price: 59.9, available: true },
  { id: 'suco-natural', businessId, name: 'Suco natural', description: 'Laranja, limão ou maracujá', category: 'Bebidas', price: 11.9, available: false }
];

function defaultSettings(business: Business): StorefrontSettings {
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

async function currentBusiness(userId: string) {
  const user = (await readCollection<User>('users')).find((item) => item.id === userId);
  if (!user) return null;
  return (await readCollection<Business>('businesses')).find((item) => item.id === user.businessId) ?? null;
}

async function settingsFor(business: Business, persist = false) {
  const existing = (await readCollection<StorefrontSettings>('storefront-settings')).find((item) => item.businessId === business.id);
  if (existing) return existing;
  const created = defaultSettings(business);
  if (persist) await mutateCollection<StorefrontSettings, StorefrontSettings>('storefront-settings', (items) => ({ items: [...items, created], result: created }));
  return created;
}

async function resolvePublicStore(slug: string) {
  const businesses = await readCollection<Business>('businesses');
  const settings = await readCollection<StorefrontSettings>('storefront-settings');
  const saved = settings.find((item) => item.slug === slug);
  const business = saved ? businesses.find((item) => item.id === saved.businessId) : businesses.find((item) => publicSlug(item) === slug);
  if (!business) return null;
  return { business, settings: saved ?? defaultSettings(business) };
}

function validPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'number' && Number.isFinite(part));
}

function publicDeliveryAddress(value: unknown): StorefrontCustomerAddress | undefined {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const address: StorefrontCustomerAddress = {
    cep: text(input.cep, 9).replace(/\D/g, ''),
    street: text(input.street),
    number: text(input.number, 20),
    complement: text(input.complement, 80),
    neighborhood: text(input.neighborhood, 80),
    city: text(input.city, 80),
    state: text(input.state, 2).toUpperCase()
  };
  return address.cep.length === 8 && address.street && address.number && address.city && address.state.length === 2 ? address : undefined;
}

async function addressPoint(address: StorefrontCustomerAddress): Promise<[number, number] | undefined> {
  const result = await geocodeAddress(address);
  return result ? [result.latitude, result.longitude] : undefined;
}

export function pointInsidePolygon(point: [number, number], polygon: [number, number][]) {
  const [latitude, longitude] = point;
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [yi, xi] = polygon[index];
    const [yj, xj] = polygon[previous];
    if ((yi > latitude) !== (yj > latitude) && longitude < ((xj - xi) * (latitude - yi)) / ((yj - yi) || Number.EPSILON) + xi) inside = !inside;
  }
  return inside;
}

function distanceKm(first: [number, number], second: [number, number]) {
  const radians = (value: number) => value * Math.PI / 180;
  const deltaLatitude = radians(second[0] - first[0]);
  const deltaLongitude = radians(second[1] - first[1]);
  const value = Math.sin(deltaLatitude / 2) ** 2 + Math.cos(radians(first[0])) * Math.cos(radians(second[0])) * Math.sin(deltaLongitude / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function matchingZone(zones: DeliveryZone[], point?: [number, number]) {
  if (!point) return undefined;
  return zones.filter((zone) => zone.active).find((zone) => zone.points && zone.points.length >= 3
    ? pointInsidePolygon(point, zone.points)
    : zone.radiusKm > 0 && distanceKm(point, zone.center) <= zone.radiusKm);
}

export function deliveryQuote(settings: StorefrontSettings, delivery: StorefrontDelivery | undefined, fulfillment: 'delivery' | 'pickup', subtotal: number, point?: [number, number]) {
  if (fulfillment === 'pickup') {
    if (!settings.pickupEnabled) return { error: 'A retirada não está disponível no momento.' };
    return { fee: 0, minimumOrder: settings.minimumOrder, zoneId: undefined };
  }
  if (!settings.deliveryEnabled) return { error: 'A entrega não está disponível no momento.' };
  const activeZones = delivery?.zones.filter((zone) => zone.active) ?? [];
  if (!activeZones.length || !point) return { error: 'Sinto muito, não entregamos na sua região' };
  const zone = matchingZone(activeZones, point);
  if (!zone) return { error: 'Sinto muito, não entregamos na sua região' };
  const minimumOrder = Math.max(settings.minimumOrder, zone?.minimumOrder ?? 0);
  if (subtotal < minimumOrder) return { error: `O pedido mínimo para este endereço é R$ ${minimumOrder.toFixed(2).replace('.', ',')}.` };
  return { fee: zone.fee, minimumOrder, zoneId: zone.id };
}

export function initialStorefrontOrderStatus(settings: StorefrontSettings): StorefrontOrderStatus {
  return settings.autoAcceptOrders ? 'preparing' : 'waiting';
}

function limitPublicRequest(key: string) {
  const now = Date.now();
  const recent = (requestWindows.get(key) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 12) return false;
  recent.push(now);
  requestWindows.set(key, recent);
  return true;
}

router.get('/public/:slug', wrap(async (req, res) => {
  const resolved = await resolvePublicStore(String(req.params.slug));
  if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
  const savedProducts = (await readCollection<MenuProduct>('menu-products')).filter((item) => item.businessId === resolved.business.id);
  const response: PublicStorefront = {
    business: {
      name: resolved.business.name,
      description: resolved.business.description,
      city: resolved.business.city,
      state: resolved.business.state,
      whatsapp: resolved.business.whatsapp,
      instagram: resolved.business.instagram
    },
    settings: resolved.settings,
    products: (savedProducts.length ? savedProducts : defaultProducts(resolved.business.id)).filter((item) => item.available)
  };
  res.json(response);
}));

router.post('/public/:slug/quote', wrap(async (req, res) => {
  const resolved = await resolvePublicStore(String(req.params.slug));
  if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
  const fulfillment = req.body?.fulfillment === 'pickup' ? 'pickup' : 'delivery';
  const subtotal = amount(req.body?.subtotal);
  const delivery = (await readCollection<StorefrontDelivery>('storefront-delivery')).find((item) => item.businessId === resolved.business.id);
  const address = fulfillment === 'delivery' ? publicDeliveryAddress(req.body?.address) : undefined;
  if (fulfillment === 'delivery' && !address) return res.status(400).json({ message: 'Preencha o endereço completo para calcular a entrega.' });
  if (fulfillment === 'delivery' && !delivery?.zones.some((zone) => zone.active)) return res.status(422).json({ message: 'Sinto muito, não entregamos na sua região' });
  let point: [number, number] | undefined;
  try {
    point = address ? await addressPoint(address) : undefined;
  } catch {
    return res.status(503).json({ message: 'Não foi possível consultar o mapa agora. Tente novamente.' });
  }
  const quote = deliveryQuote(resolved.settings, delivery, fulfillment, subtotal, point);
  if ('error' in quote) return res.status(422).json({ message: quote.error });
  res.json({ ...quote, total: subtotal + quote.fee });
}));

router.post('/public/:slug/orders', wrap(async (req, res) => {
  if (!limitPublicRequest(`${req.ip}:${req.params.slug}`)) return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' });
  const resolved = await resolvePublicStore(String(req.params.slug));
  if (!resolved || !resolved.settings.enabled) return res.status(404).json({ message: 'Cardápio não encontrado.' });
  if (!resolved.settings.acceptingOrders) return res.status(409).json({ message: 'A loja não está aceitando pedidos agora.' });

  const customerName = text(req.body?.customerName, 80);
  const customerPhone = text(req.body?.customerPhone, 24);
  const phoneDigits = customerPhone.replace(/\D/g, '');
  if (customerName.length < 2 || phoneDigits.length < 10 || phoneDigits.length > 15) return res.status(400).json({ message: 'Informe nome e WhatsApp válidos.' });
  const requested = Array.isArray(req.body?.items) ? req.body.items.slice(0, 60) as { productId?: unknown; quantity?: unknown }[] : [];
  const products = (await readCollection<MenuProduct>('menu-products')).filter((item) => item.businessId === resolved.business.id);
  const catalog = products.length ? products : defaultProducts(resolved.business.id);
  const items = requested.flatMap((requestedItem) => {
    const product = catalog.find((item) => item.id === requestedItem.productId && item.available);
    const quantity = Math.floor(amount(requestedItem.quantity));
    return product && quantity >= 1 && quantity <= 50 ? [{ productId: product.id, name: product.name, quantity, unitPrice: product.price, total: product.price * quantity }] : [];
  });
  if (!items.length || items.length !== requested.length) return res.status(400).json({ message: 'Revise os itens do carrinho.' });
  const subtotal = items.reduce((sum, item) => sum + item.total, 0);
  const fulfillment = req.body?.fulfillment === 'pickup' ? 'pickup' : 'delivery';
  let address = fulfillment === 'delivery' ? publicDeliveryAddress(req.body?.address) : undefined;
  if (fulfillment === 'delivery' && !address) return res.status(400).json({ message: 'Preencha o endereço completo para entrega.' });
  const delivery = (await readCollection<StorefrontDelivery>('storefront-delivery')).find((item) => item.businessId === resolved.business.id);
  if (fulfillment === 'delivery' && !delivery?.zones.some((zone) => zone.active)) return res.status(422).json({ message: 'Sinto muito, não entregamos na sua região' });
  let point: [number, number] | undefined;
  try {
    point = address ? await addressPoint(address) : undefined;
  } catch {
    return res.status(503).json({ message: 'Não foi possível consultar o mapa agora. Tente novamente.' });
  }
  if (address && point) address = { ...address, latitude: point[0], longitude: point[1] };
  const quote = deliveryQuote(resolved.settings, delivery, fulfillment, subtotal, point);
  if ('error' in quote) return res.status(422).json({ message: quote.error });
  const payment = req.body?.payment === 'cash' || req.body?.payment === 'card' ? req.body.payment : 'pix';
  const now = new Date().toISOString();
  const created = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
    const orderNumber = Math.max(2000, ...orders.filter((item) => item.businessId === resolved.business.id).map((item) => item.orderNumber)) + 1;
    const order: StorefrontOrder = {
      id: randomUUID(), publicToken: randomUUID().replace(/-/g, ''), businessId: resolved.business.id, orderNumber,
      customerName, customerPhone, fulfillment, address, zoneId: quote.zoneId, items, subtotal, deliveryFee: quote.fee, total: subtotal + quote.fee,
      payment, changeFor: payment === 'cash' ? amount(req.body?.changeFor) || undefined : undefined, note: text(req.body?.note, 500) || undefined,
      status: initialStorefrontOrderStatus(resolved.settings), createdAt: now, updatedAt: now
    };
    return { items: [...orders, order], result: order };
  });
  if (!created) return res.status(500).json({ message: 'Não foi possível criar o pedido.' });

  const customerId = `site-${resolved.business.id}-${phoneDigits}`;
  await mutateCollection<Customer, undefined>('customers', (customers) => {
    const index = customers.findIndex((item) => item.id === customerId);
    const previous = index >= 0 ? customers[index] : undefined;
    const customer: Customer = { id: customerId, businessId: resolved.business.id, name: customerName, phone: customerPhone, totalOrders: (previous?.totalOrders ?? 0) + 1, totalSpent: (previous?.totalSpent ?? 0) + created.total, averageTicket: ((previous?.totalSpent ?? 0) + created.total) / ((previous?.totalOrders ?? 0) + 1), lastOrderAt: now, createdAt: previous?.createdAt ?? now };
    const next = [...customers]; if (index >= 0) next[index] = customer; else next.push(customer);
    return { items: next, result: undefined };
  });
  await mutateCollection<Order, undefined>('orders', (orders) => ({ items: [...orders, { id: created.id, businessId: created.businessId, customerId, total: created.total, items: created.items.map((item) => `${item.quantity}x ${item.name}`), channel: 'Cardápio digital', status: created.status, createdAt: created.createdAt }], result: undefined }));
  res.status(201).json(created);
}));

router.get('/public/orders/:token', wrap(async (req, res) => {
  const order = (await readCollection<StorefrontOrder>('storefront-orders')).find((item) => item.publicToken === req.params.token);
  if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
  res.json(order);
}));

router.use(requireAuth);

router.get('/', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const settings = await settingsFor(business, true);
  const products = (await readCollection<MenuProduct>('menu-products')).filter((item) => item.businessId === business.id);
  const delivery = (await readCollection<StorefrontDelivery>('storefront-delivery')).find((item) => item.businessId === business.id) ?? null;
  res.json({ settings, products, delivery });
}));

router.put('/catalog', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  if (!Array.isArray(req.body?.products) || req.body.products.length > 250) return res.status(400).json({ message: 'Catálogo inválido.' });
  const products: MenuProduct[] = req.body.products.map((item: Record<string, unknown>) => ({
    id: text(item.id, 100) || randomUUID(), businessId: business.id, name: text(item.name, 100), description: text(item.description, 500), category: text(item.category, 80),
    price: amount(item.price), available: item.available !== false, image: text(item.image, 700_000) || undefined
  }));
  if (products.some((item) => !item.name || !item.category || item.price <= 0)) return res.status(400).json({ message: 'Preencha nome, categoria e preço de todos os produtos.' });
  await mutateCollection<MenuProduct, undefined>('menu-products', (items) => ({ items: [...items.filter((item) => item.businessId !== business.id), ...products], result: undefined }));
  res.json(products);
}));

router.put('/delivery', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const rawZones = Array.isArray(req.body?.zones) ? req.body.zones.slice(0, 50) as Record<string, unknown>[] : [];
  const zones: DeliveryZone[] = rawZones.map((zone, index) => ({
    id: text(zone.id, 100) || randomUUID(), name: text(zone.name, 80) || `Área ${index + 1}`, center: validPoint(zone.center) ? zone.center : [0, 0], radiusKm: amount(zone.radiusKm), fee: amount(zone.fee), minimumOrder: amount(zone.minimumOrder), active: zone.active !== false, color: text(zone.color, 20) || '#3273ff',
    points: Array.isArray(zone.points) ? zone.points.filter(validPoint).slice(0, 200) : undefined
  }));
  const address = req.body?.address && validPoint(req.body.address.center) ? { ...req.body.address, center: req.body.address.center } : null;
  const delivery: StorefrontDelivery = { id: business.id, businessId: business.id, address, zones, updatedAt: new Date().toISOString() };
  await mutateCollection<StorefrontDelivery, undefined>('storefront-delivery', (items) => ({ items: [...items.filter((item) => item.businessId !== business.id), delivery], result: undefined }));
  res.json(delivery);
}));

router.put('/settings', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const previous = await settingsFor(business);
  const slug = text(req.body?.slug, 80) ? slugify(text(req.body.slug, 80)) : previous.slug;
  const duplicate = (await readCollection<StorefrontSettings>('storefront-settings')).some((item) => item.slug === slug && item.businessId !== business.id);
  if (duplicate) return res.status(409).json({ message: 'Este endereço público já está em uso.' });
  const settings: StorefrontSettings = { ...previous, slug, enabled: req.body?.enabled ?? previous.enabled, acceptingOrders: req.body?.acceptingOrders ?? previous.acceptingOrders, autoAcceptOrders: typeof req.body?.autoAcceptOrders === 'boolean' ? req.body.autoAcceptOrders : previous.autoAcceptOrders ?? false, deliveryEnabled: req.body?.deliveryEnabled ?? previous.deliveryEnabled, pickupEnabled: req.body?.pickupEnabled ?? previous.pickupEnabled, defaultDeliveryFee: amount(req.body?.defaultDeliveryFee, previous.defaultDeliveryFee), minimumOrder: amount(req.body?.minimumOrder, previous.minimumOrder), estimatedDeliveryMinutes: amount(req.body?.estimatedDeliveryMinutes, previous.estimatedDeliveryMinutes), estimatedPickupMinutes: amount(req.body?.estimatedPickupMinutes, previous.estimatedPickupMinutes), updatedAt: new Date().toISOString() };
  await mutateCollection<StorefrontSettings, undefined>('storefront-settings', (items) => ({ items: [...items.filter((item) => item.businessId !== business.id), settings], result: undefined }));
  res.json(settings);
}));

router.get('/orders', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  res.json((await readCollection<StorefrontOrder>('storefront-orders')).filter((item) => item.businessId === business.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}));

router.patch('/orders/:id', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  const status = req.body?.status as StorefrontOrderStatus;
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  if (!orderStatuses.includes(status)) return res.status(400).json({ message: 'Situação do pedido inválida.' });
  const updated = await mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
    const index = orders.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
    if (index < 0) return null;
    const order = { ...orders[index], status, updatedAt: new Date().toISOString() };
    const next = [...orders]; next[index] = order;
    return { items: next, result: order };
  });
  if (!updated) return res.status(404).json({ message: 'Pedido não encontrado.' });
  await mutateCollection<Order, undefined>('orders', (orders) => ({ items: orders.map((item) => item.id === updated.id ? { ...item, status: updated.status } : item), result: undefined }));
  res.json(updated);
}));

export default router;
