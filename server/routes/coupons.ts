import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Coupon, StorefrontOrder } from '../../src/types';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { couponUsage } from '../services/couponUsage';
import { currentBusiness } from '../services/currentBusiness';
import { wrap } from '../utils/asyncHandler';
import { parseCoupon } from '../validation/coupons';
import { requirePermission } from '../services/team';
import { recordActivity } from '../services/activity';
import { activityDetails } from '../../src/utils/atividades';
import { describeCoupon } from '../../src/utils/coupons';

/** Cupons de desconto do cardápio digital (painel da loja). */
const router = Router();
router.use(requireAuth);

const duplicateMessage = 'Já existe um cupom com este código.';

router.get(
  '/',
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const coupons = await readCollectionBy<Coupon>('coupons', 'businessId', business.id);
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.json(
      coupons
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((coupon) => ({ ...coupon, uses: couponUsage(orders, business.id, coupon.code).uses }))
    );
  })
);

router.post(
  '/',
  requirePermission('marketing'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseCoupon(req.body);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const now = new Date().toISOString();
    const created = await mutateCollection<Coupon, Coupon | null>('coupons', (coupons) => {
      if (coupons.some((item) => item.businessId === business.id && item.code === parsed.value.code))
        return { items: coupons, result: null };
      const coupon: Coupon = {
        id: randomUUID(),
        businessId: business.id,
        ...parsed.value,
        createdAt: now,
        updatedAt: now
      };
      return { items: [...coupons, coupon], result: coupon };
    });
    if (!created) return res.status(409).json({ message: duplicateMessage });
    await recordActivity(req, 'coupon.create', activityDetails(`Cupom ${created.code}`, describeCoupon(created)));
    res.status(201).json({ ...created, uses: 0 });
  })
);

router.put(
  '/:id',
  requirePermission('marketing'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseCoupon(req.body);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const outcome = await mutateCollection<Coupon, Coupon | 'duplicate'>('coupons', (coupons) => {
      const index = coupons.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      if (
        coupons.some(
          (item) => item.businessId === business.id && item.id !== req.params.id && item.code === parsed.value.code
        )
      )
        return { items: coupons, result: 'duplicate' };
      const coupon: Coupon = {
        ...coupons[index],
        ...parsed.value,
        maxUses: parsed.value.maxUses,
        expiresOn: parsed.value.expiresOn,
        updatedAt: new Date().toISOString()
      };
      const next = [...coupons];
      next[index] = coupon;
      return { items: next, result: coupon };
    });
    if (!outcome) return res.status(404).json({ message: 'Cupom não encontrado.' });
    if (outcome === 'duplicate') return res.status(409).json({ message: duplicateMessage });
    await recordActivity(
      req,
      'coupon.update',
      activityDetails(`Cupom ${outcome.code}`, describeCoupon(outcome), outcome.active ? 'ativo' : 'pausado')
    );
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.json({ ...outcome, uses: couponUsage(orders, business.id, outcome.code).uses });
  })
);

router.delete(
  '/:id',
  requirePermission('marketing'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const doomed = (await readCollectionBy<Coupon>('coupons', 'businessId', business.id)).find(
      (item) => item.id === req.params.id
    );
    const removed = await mutateCollection<Coupon, boolean>('coupons', (coupons) => {
      const next = coupons.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
      return next.length === coupons.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Cupom não encontrado.' });
    await recordActivity(req, 'coupon.delete', `Cupom ${doomed?.code ?? ''}`.trim());
    res.status(204).end();
  })
);

export default router;
