import { Router } from 'express';
import type { MenuProduct, StorefrontDelivery, StorefrontOrder, StorefrontSettings } from '../../src/types';
import type { FirstStepId } from '../../src/utils/primeirosPassos';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { noticeSettingsFor } from '../services/orderNotices';
import { autoRepliesFor } from '../services/respostasAutomaticas';
import { getConnectionForBusiness } from '../services/whatsapp';
import { wrap } from '../utils/asyncHandler';

/**
 * Primeiros passos (guia do Início): diz o que a loja já configurou. Só leitura, nada sigiloso sai daqui:
 * apenas "feito" ou "não feito" de cada passo. A impressora e a divulgação são marcadas no navegador.
 */
const router = Router();
router.use(requireAuth);

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [[settings], products, [delivery], orders, connection, autoReplies, notices] = await Promise.all([
      readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id),
      readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id),
      readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      getConnectionForBusiness(business.id),
      autoRepliesFor(business.id),
      noticeSettingsFor(business.id)
    ]);
    const done: Partial<Record<FirstStepId, boolean>> = {
      'store-data': Boolean(business.name && business.city && business.whatsapp),
      look: Boolean(settings?.appearance?.logo),
      menu: products.length > 0,
      hours: Boolean(settings?.openingHours?.enabled),
      // Só retirada (entrega desligada) também conta como pronto.
      delivery: settings?.deliveryEnabled === false || Boolean(delivery?.address && delivery.zones.length),
      payment: Boolean(settings?.pix?.enabled && settings.pix.key),
      whatsapp: Boolean(connection),
      'auto-replies': autoReplies.enabled,
      notices: Object.values(notices.steps).some((step) => step.enabled),
      'test-order': orders.length > 0
    };
    res.json({ done });
  })
);

export default router;
