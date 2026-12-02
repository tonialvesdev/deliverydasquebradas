import { randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Business, Courier, StorefrontOrder } from '../../src/types';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import {
  courierReport,
  isDayOff,
  forgetLocation,
  LOCATIONS,
  parseCourier,
  storeCourierLocations,
  type CourierLocation
} from '../services/couriers';
import { currentBusiness } from '../services/currentBusiness';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';
import { changeOrderStatus } from './storefront';
import { validPoint } from '../../src/utils/rastreamento';
import { saoPauloDay } from '../../src/utils/orderStatus';

/** Cadastro de entregadores e relatório de entregas (painel da loja). */
const router = Router();

/* ---------- link do entregador (público, pelo código pessoal) ---------- */

const hits = new Map<string, number[]>();
/** Até 30 acessos por minuto por código: a página atualiza sozinha a cada 20 s. */
function limited(key: string) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < 60_000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > 30;
}

async function courierByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const all = await readCollectionBy<Courier>('couriers', 'accessToken', token);
  const courier = all.find((item) => item.accessToken === token && item.active);
  if (!courier) return null;
  const [business] = await readCollectionBy<Business>('businesses', 'id', courier.businessId);
  return business ? { courier, business } : null;
}

/** Pedido como o entregador precisa ver: endereço, contato, o que cobrar e itens. */
const forCourier = (order: StorefrontOrder) => ({
  id: order.id,
  orderNumber: order.orderNumber,
  status: order.status,
  customerName: order.customerName,
  customerPhone: order.customerPhone,
  address: order.address,
  addressText: order.addressText,
  total: order.total,
  totalPending: order.totalPending,
  payment: order.payment,
  paymentLabel: order.paymentLabel,
  changeFor: order.changeFor,
  paid: Boolean(order.paidAt),
  note: order.note,
  itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
  createdAt: order.createdAt,
  deliveredAt: order.deliveredAt
});

router.get(
  '/public/:token',
  wrap(async (req, res) => {
    const token = String(req.params.token);
    if (limited(token)) return res.status(429).json({ message: 'Muitas atualizações. Aguarde um minuto.' });
    const found = await courierByToken(token);
    if (!found) return res.status(404).json({ message: 'Link inválido. Peça um link novo à loja.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', found.business.id);
    const mine = orders.filter((order) => order.courierId === found.courier.id && order.fulfillment === 'delivery');
    const today = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
    const deliveredToday = mine.filter(
      (order) =>
        order.status === 'finished' &&
        new Date(Date.parse(order.deliveredAt ?? order.updatedAt) - 3 * 3_600_000).toISOString().slice(0, 10) === today
    );
    res.json({
      courier: { name: found.courier.name, paymentPerDelivery: found.courier.paymentPerDelivery },
      business: { name: found.business.name, whatsapp: found.business.whatsapp },
      orders: mine
        .filter((order) => order.status === 'preparing' || order.status === 'ready' || order.status === 'delivery')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(forCourier),
      deliveredToday: deliveredToday.length
    });
  })
);

/** "Saí para entrega" (em preparo ou pronto → em rota) ou "Entreguei" (em rota → concluído). */
router.post(
  '/public/:token/orders/:orderId',
  wrap(async (req, res) => {
    const token = String(req.params.token);
    if (limited(token)) return res.status(429).json({ message: 'Muitas tentativas. Aguarde um minuto.' });
    const found = await courierByToken(token);
    if (!found) return res.status(404).json({ message: 'Link inválido. Peça um link novo à loja.' });
    const action = req.body?.action;
    if (action !== 'picked' && action !== 'delivered') return res.status(400).json({ message: 'Ação inválida.' });
    const status = action === 'picked' ? 'delivery' : 'finished';
    const updated = await changeOrderStatus(found.business, String(req.params.orderId), status, (order) => {
      // Só pedidos deste entregador, na etapa certa.
      if (order.courierId !== found.courier.id || order.fulfillment !== 'delivery') return null;
      if (action === 'picked' && order.status !== 'preparing' && order.status !== 'ready') return null;
      if (action === 'delivered' && !['preparing', 'ready', 'delivery'].includes(order.status)) return null;
      return action === 'delivered' ? { deliveredAt: new Date().toISOString() } : {};
    });
    if (!updated) return res.status(409).json({ message: 'Este pedido mudou na loja. Atualize a página.' });
    // Sem mais nada em rota, a posição do entregador é apagada.
    if (action === 'delivered') {
      const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', found.business.id);
      if (!orders.some((order) => order.courierId === found.courier.id && order.status === 'delivery'))
        await forgetLocation(found.courier.id);
    }
    res.json({ order: forCourier(updated) });
  })
);

/**
 * Posição do entregador em rota, mandada pela página dele a cada ~15 s. Fica só a última (sem histórico de
 * trajeto) e só enquanto ele tem pedido em rota: o cliente desse pedido vê no mapa do acompanhamento.
 */
router.post(
  '/public/:token/location',
  wrap(async (req, res) => {
    const token = String(req.params.token);
    if (limited(`local:${token}`)) return res.status(429).json({ message: 'Muitas atualizações. Aguarde um minuto.' });
    const found = await courierByToken(token);
    if (!found) return res.status(404).json({ message: 'Link inválido. Peça um link novo à loja.' });
    const point = { latitude: Number(req.body?.latitude), longitude: Number(req.body?.longitude) };
    if (!validPoint(point)) return res.status(400).json({ message: 'Posição inválida.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', found.business.id);
    const inRoute = orders.some((order) => order.courierId === found.courier.id && order.status === 'delivery');
    if (!inRoute) {
      await forgetLocation(found.courier.id);
      return res.json({ sharing: false });
    }
    const accuracy = Number(req.body?.accuracy);
    const location: CourierLocation = {
      id: found.courier.id,
      businessId: found.business.id,
      courierId: found.courier.id,
      ...point,
      accuracy: Number.isFinite(accuracy) && accuracy > 0 ? Math.round(accuracy) : undefined,
      at: new Date().toISOString()
    };
    await mutateCollection<CourierLocation, true>(LOCATIONS, (items) => ({
      items: [...items.filter((item) => item.id !== location.id), location],
      result: true
    }));
    res.json({ sharing: true });
  })
);

router.use(requireAuth);

/** Link pessoal do entregador (gera na primeira vez; "novo" invalida o anterior). */
router.post(
  '/:id/link',
  requirePermission('settings', 'orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const renew = req.body?.renew === true;
    const updated = await mutateCollection<Courier, Courier>('couriers', (couriers) => {
      const index = couriers.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      if (couriers[index].accessToken && !renew) return { items: couriers, result: couriers[index] };
      const next = [...couriers];
      next[index] = {
        ...couriers[index],
        accessToken: randomBytes(24).toString('base64url'),
        updatedAt: new Date().toISOString()
      };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Entregador não encontrado.' });
    res.json({ token: updated.accessToken });
  })
);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  '/',
  requirePermission('orders', 'settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const couriers = await readCollectionBy<Courier>('couriers', 'businessId', business.id);
    res.json(couriers.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)));
  })
);

/** Onde estão os entregadores em rota agora (posição dos últimos minutos), para o mapa do gestor de pedidos. */
router.get(
  '/locations',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(await storeCourierLocations(business.id));
  })
);

/** Entregas por entregador entre `from` e `to` (dias AAAA-MM-DD no horário de Brasília, inclusive). */
router.get(
  '/report',
  requirePermission('reports', 'settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const from = String(req.query.from ?? '');
    const to = String(req.query.to ?? '');
    if (!DAY.test(from) || !DAY.test(to) || from > to) return res.status(400).json({ message: 'Período inválido.' });
    // Meia-noite de Brasília, e não a do servidor (em UTC as entregas da noite cairiam no dia seguinte).
    const start = new Date(`${from}T00:00:00-03:00`);
    const end = new Date(Date.parse(`${to}T00:00:00-03:00`) + 86_400_000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()))
      return res.status(400).json({ message: 'Período inválido.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    const couriers = await readCollectionBy<Courier>('couriers', 'businessId', business.id);
    res.json(courierReport(orders, couriers, start, end));
  })
);

router.post(
  '/',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseCourier(req.body);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const now = new Date().toISOString();
    const courier: Courier = {
      id: randomUUID(),
      businessId: business.id,
      ...parsed.value,
      createdAt: now,
      updatedAt: now
    };
    await mutateCollection<Courier, undefined>('couriers', (couriers) => ({
      items: [...couriers, courier],
      result: undefined
    }));
    res.status(201).json(courier);
  })
);

router.put(
  '/:id',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseCourier(req.body);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const updated = await mutateCollection<Courier, Courier>('couriers', (couriers) => {
      const index = couriers.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const courier = { ...couriers[index], ...parsed.value, updatedAt: new Date().toISOString() };
      const next = [...couriers];
      next[index] = courier;
      return { items: next, result: courier };
    });
    if (!updated) return res.status(404).json({ message: 'Entregador não encontrado.' });
    res.json(updated);
  })
);

/** Folga de hoje: o entregador some da escolha do entregador nos pedidos até o fim do dia (horário de Brasília). */
router.post(
  '/:id/folga',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (typeof req.body?.today !== 'boolean') return res.status(400).json({ message: 'Informe se é folga hoje.' });
    const today = saoPauloDay(new Date());
    const updated = await mutateCollection<Courier, Courier>('couriers', (couriers) => {
      const index = couriers.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const { dayOff: _anterior, ...rest } = couriers[index];
      const courier: Courier = {
        ...rest,
        ...(req.body.today ? { dayOff: today } : {}),
        updatedAt: new Date().toISOString()
      };
      const next = [...couriers];
      next[index] = courier;
      return { items: next, result: courier };
    });
    if (!updated) return res.status(404).json({ message: 'Entregador não encontrado.' });
    res.json({ ...updated, offToday: isDayOff(updated, today) });
  })
);

/** Remove o cadastro; os pedidos já entregues guardam o nome e continuam no relatório. */
router.delete(
  '/:id',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const removed = await mutateCollection<Courier, boolean>('couriers', (couriers) => {
      const next = couriers.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
      return next.length === couriers.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Entregador não encontrado.' });
    res.status(204).end();
  })
);

export default router;
