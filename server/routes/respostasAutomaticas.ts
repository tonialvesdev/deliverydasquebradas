import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { attendantConfigured, eligibleBusiness } from '../services/atendente';
import { currentBusiness } from '../services/currentBusiness';
import { autoRepliesFor, saveAutoReplies } from '../services/respostasAutomaticas';
import { requirePermission } from '../services/team';
import { getConnectionForBusiness } from '../services/whatsapp';
import { wrap } from '../utils/asyncHandler';

/** Respostas automáticas do WhatsApp sem IA (grátis): textos da loja e situação (WhatsApp conectado, IA ativa). */
const router = Router();
router.use(requireAuth, requirePermission('settings'));

async function view(businessId: string) {
  const [settings, connection, ai] = await Promise.all([
    autoRepliesFor(businessId),
    getConnectionForBusiness(businessId),
    attendantConfigured() ? eligibleBusiness(businessId) : null
  ]);
  return { settings, whatsappConnected: Boolean(connection), aiActive: Boolean(ai) };
}

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(await view(business.id));
  })
);

router.put(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    await saveAutoReplies(business.id, req.body);
    res.json(await view(business.id));
  })
);

export default router;
