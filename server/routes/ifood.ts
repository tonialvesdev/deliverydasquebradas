import { Router } from 'express';
import { AttemptLimiter, minutesText } from '../auth/attempts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import {
  answerIfoodDispute,
  chooseIfoodMerchant,
  finishIfoodLink,
  ifoodCancellationReasons,
  ifoodStatus,
  retryIfoodSync,
  startIfoodLink,
  unlinkIfood
} from '../services/ifood/service';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { recordActivity } from '../services/activity';

/** Integração com o iFood: vínculo da loja e ações do PDV sobre pedidos do iFood. */
const router = Router();
router.use(requireAuth);

/** Gerar código e trocar o código de autorização chamam o iFood: limitado por estabelecimento. */
const linkAttempts = new AttemptLimiter(10, 15 * 60_000);

router.get(
  '/status',
  requirePermission('settings', 'orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(await ifoodStatus(business.id));
  })
);

router.post(
  '/link/start',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const blocked = linkAttempts.blockedFor(business.id);
    if (blocked)
      return res.status(429).json({ message: `Muitas tentativas. Tente de novo em ${minutesText(blocked)}.` });
    linkAttempts.record(business.id);
    const outcome = await startIfoodLink(business.id);
    if ('error' in outcome) return res.status(outcome.status ?? 400).json({ message: outcome.error });
    res.json(await ifoodStatus(business.id));
  })
);

router.post(
  '/link/finish',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const blocked = linkAttempts.blockedFor(business.id);
    if (blocked)
      return res.status(429).json({ message: `Muitas tentativas. Tente de novo em ${minutesText(blocked)}.` });
    linkAttempts.record(business.id);
    const outcome = await finishIfoodLink(business.id, req.body?.authorizationCode);
    if ('error' in outcome) return res.status(outcome.status ?? 400).json({ message: outcome.error });
    linkAttempts.reset(business.id);
    await recordActivity(req, 'ifood.link');
    res.json(await ifoodStatus(business.id));
  })
);

router.post(
  '/merchant',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const outcome = await chooseIfoodMerchant(business.id, req.body?.merchantId);
    if ('error' in outcome) return res.status(outcome.status ?? 400).json({ message: outcome.error });
    res.json(await ifoodStatus(business.id));
  })
);

router.delete(
  '/link',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    await unlinkIfood(business.id);
    await recordActivity(req, 'ifood.unlink');
    res.json(await ifoodStatus(business.id));
  })
);

router.get(
  '/orders/:id/cancellation-reasons',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const result = await ifoodCancellationReasons(business.id, String(req.params.id));
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    res.json(result);
  })
);

router.post(
  '/orders/:id/retry',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const order = await retryIfoodSync(business.id, String(req.params.id));
    if (!order) return res.status(404).json({ message: 'Pedido do iFood não encontrado.' });
    res.json(order);
  })
);

router.post(
  '/orders/:id/dispute',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const result = await answerIfoodDispute(business.id, String(req.params.id), req.body?.accept === true);
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    await recordActivity(req, 'ifood.dispute', req.body?.accept === true ? 'Aceitou' : 'Recusou');
    res.json(result);
  })
);

export default router;
