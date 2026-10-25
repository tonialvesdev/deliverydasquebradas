import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Courier, StorefrontOrder } from '../../src/types';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { courierReport, parseCourier } from '../services/couriers';
import { currentBusiness } from '../services/currentBusiness';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';

/** Cadastro de entregadores e relatório de entregas (painel da loja). */
const router = Router();
router.use(requireAuth);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

router.get('/', requirePermission('orders', 'settings'), wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const couriers = await readCollectionBy<Courier>('couriers', 'businessId', business.id);
  res.json(couriers.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)));
}));

/** Entregas por entregador entre `from` e `to` (dias AAAA-MM-DD do horário local, inclusive). */
router.get('/report', requirePermission('reports', 'settings'), wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? '');
  if (!DAY.test(from) || !DAY.test(to) || from > to) return res.status(400).json({ message: 'Período inválido.' });
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1);
  const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
  const couriers = await readCollectionBy<Courier>('couriers', 'businessId', business.id);
  res.json(courierReport(orders, couriers, start, end));
}));

router.post('/', requirePermission('settings'), wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const parsed = parseCourier(req.body);
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  const now = new Date().toISOString();
  const courier: Courier = { id: randomUUID(), businessId: business.id, ...parsed.value, createdAt: now, updatedAt: now };
  await mutateCollection<Courier, undefined>('couriers', (couriers) => ({ items: [...couriers, courier], result: undefined }));
  res.status(201).json(courier);
}));

router.put('/:id', requirePermission('settings'), wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const parsed = parseCourier(req.body);
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  const updated = await mutateCollection<Courier, Courier>('couriers', (couriers) => {
    const index = couriers.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
    if (index < 0) return null;
    const courier = { ...couriers[index], ...parsed.value, updatedAt: new Date().toISOString() };
    const next = [...couriers]; next[index] = courier;
    return { items: next, result: courier };
  });
  if (!updated) return res.status(404).json({ message: 'Entregador não encontrado.' });
  res.json(updated);
}));

/** Remove o cadastro; os pedidos já entregues guardam o nome e continuam no relatório. */
router.delete('/:id', requirePermission('settings'), wrap(async (req: AuthenticatedRequest, res) => {
  const business = await currentBusiness(req.userId!);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const removed = await mutateCollection<Courier, boolean>('couriers', (couriers) => {
    const next = couriers.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
    return next.length === couriers.length ? null : { items: next, result: true };
  });
  if (!removed) return res.status(404).json({ message: 'Entregador não encontrado.' });
  res.status(204).end();
}));

export default router;
