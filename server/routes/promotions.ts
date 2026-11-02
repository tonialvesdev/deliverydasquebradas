import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { MenuProduct } from '../../src/types';
import { MAX_PROMOTIONS, sanitizePromotion, type Promotion } from '../../src/utils/promocoes';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';
import { recordActivity } from '../services/activity';
import { wrap } from '../utils/asyncHandler';

/** Promoções programadas do cardápio digital (painel da loja). */
const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission('marketing', 'menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const promotions = await readCollectionBy<Promotion>('promotions', 'businessId', business.id);
    res.json(promotions.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  })
);

router.post(
  '/',
  requirePermission('marketing'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = sanitizePromotion(
      req.body,
      await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
    );
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const now = new Date().toISOString();
    const created = await mutateCollection<Promotion, Promotion | null>('promotions', (items) => {
      if (items.filter((item) => item.businessId === business.id).length >= MAX_PROMOTIONS)
        return { items, result: null };
      const promotion: Promotion = {
        id: randomUUID(),
        businessId: business.id,
        ...parsed.value,
        createdAt: now,
        updatedAt: now
      };
      return { items: [...items, promotion], result: promotion };
    });
    if (!created) return res.status(400).json({ message: `Limite de ${MAX_PROMOTIONS} promoções. Exclua as antigas.` });
    await recordActivity(req, 'promotion.create', `Promoção ${created.name}`);
    res.status(201).json(created);
  })
);

router.put(
  '/:id',
  requirePermission('marketing'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = sanitizePromotion(
      req.body,
      await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
    );
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const updated = await mutateCollection<Promotion, Promotion>('promotions', (items) => {
      const index = items.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const next = [...items];
      next[index] = { ...items[index], ...parsed.value, updatedAt: new Date().toISOString() };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Promoção não encontrada.' });
    await recordActivity(req, 'promotion.update', `Promoção ${updated.name}`);
    res.json(updated);
  })
);

router.delete(
  '/:id',
  requirePermission('marketing'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const doomed = (await readCollectionBy<Promotion>('promotions', 'businessId', business.id)).find(
      (item) => item.id === req.params.id
    );
    const removed = await mutateCollection<Promotion, boolean>('promotions', (items) => {
      const next = items.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
      return next.length === items.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Promoção não encontrada.' });
    await recordActivity(req, 'promotion.delete', `Promoção ${doomed?.name ?? ''}`.trim());
    res.status(204).end();
  })
);

export default router;
