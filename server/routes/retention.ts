import { Router } from 'express';
import type { AbandonedCheckout, StorefrontOrder, StorefrontSettings } from '../../src/types';
import { cashbackConfig } from '../../src/utils/cashback';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireFeature } from '../services/access';
import { currentBusiness } from '../services/currentBusiness';
import { cashbackSummary, recoverySummary } from '../services/retention';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';

/** Recuperador de vendas e cashback (painel da loja). */
const router = Router();
router.use(requireAuth, requirePermission('customers'), requireFeature('crm'));

const STATUSES: AbandonedCheckout['status'][] = ['open', 'contacted', 'dismissed'];

router.get(
  '/recovery',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [checkouts, orders] = await Promise.all([
      readCollectionBy<AbandonedCheckout>('abandoned-checkouts', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    res.json(recoverySummary(checkouts, orders));
  })
);

/** Marca o checkout como contatado, descartado ou de volta para abandonado. */
router.patch(
  '/recovery/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const status = req.body?.status as AbandonedCheckout['status'];
    if (!STATUSES.includes(status)) return res.status(400).json({ message: 'Situação inválida.' });
    const updated = await mutateCollection<AbandonedCheckout, AbandonedCheckout>('abandoned-checkouts', (items) => {
      const index = items.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const before = items[index];
      if (before.status === 'converted') return { items, result: before };
      const checkout: AbandonedCheckout = {
        ...before,
        status,
        contactedAt:
          status === 'contacted'
            ? (before.contactedAt ?? new Date().toISOString())
            : status === 'open'
              ? undefined
              : before.contactedAt
      };
      const next = [...items];
      next[index] = checkout;
      return { items: next, result: checkout };
    });
    if (!updated) return res.status(404).json({ message: 'Checkout não encontrado.' });
    res.json(updated);
  })
);

router.get(
  '/cashback',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [settings] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id);
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.json({ config: cashbackConfig(settings), ...cashbackSummary(orders) });
  })
);

export default router;
