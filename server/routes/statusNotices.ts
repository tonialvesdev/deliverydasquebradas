import { Router } from 'express';
import { publicOrigin } from '../auth/passwordReset';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { recordActivity } from '../services/activity';
import { currentBusiness } from '../services/currentBusiness';
import { noticeSettingsFor, recentNotices, saveNoticeSettings } from '../services/orderNotices';
import { requirePermission } from '../services/team';
import { getConnectionForBusiness } from '../services/whatsapp';
import { wrap } from '../utils/asyncHandler';

/** Avisos de status do pedido no WhatsApp: o que enviar em cada etapa e os últimos envios. */
const router = Router();
router.use(requireAuth, requirePermission('settings'));

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const { steps } = await noticeSettingsFor(business.id);
    res.json({
      steps,
      whatsappConnected: Boolean(await getConnectionForBusiness(business.id)),
      recent: await recentNotices(business.id)
    });
  })
);

router.put(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const { steps } = await saveNoticeSettings(business.id, req.body, publicOrigin(req));
    const on = Object.values(steps).filter((step) => step.enabled).length;
    await recordActivity(req, 'settings.notices', `${on} ${on === 1 ? 'etapa ligada' : 'etapas ligadas'}`);
    res.json({
      steps,
      whatsappConnected: Boolean(await getConnectionForBusiness(business.id)),
      recent: await recentNotices(business.id)
    });
  })
);

export default router;
