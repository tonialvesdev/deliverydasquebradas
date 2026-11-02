import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { listActivity } from '../services/activity';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';

/** Registro de atividades: só quem gerencia a equipe (o dono) vê. */
const router = Router();
router.use(requireAuth, requirePermission('team'));

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
    res.json(
      await listActivity(business.id, {
        from: text(req.query.from),
        to: text(req.query.to),
        userId: text(req.query.user),
        category: text(req.query.category),
        limit: Number(req.query.limit) || undefined
      })
    );
  })
);

export default router;
