import { Router } from 'express';
import { emailPending } from '../auth/emailConfirmation';
import type { Business, Diagnostic, StorefrontOrder, User } from '../../src/types';
import { findOne, readCollectionBy } from '../database/repository';
import { runDiagnostic } from '../services/diagnosticService';
import { getAccessSummary } from '../services/access';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';
import { benchmarkFor } from '../services/benchmark';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';

const router = Router();

router.get(
  '/',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    // Buscas pelo índice (id e loja): o painel não carrega os dados das outras lojas para abrir.
    const user = await findOne<User>('users', req.userId!);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });

    const business = user.businessId ? await findOne<Business>('businesses', user.businessId) : undefined;
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });

    const diagnostic =
      (await readCollectionBy<Diagnostic>('diagnostics', 'businessId', business.id))[0] ||
      (await runDiagnostic(business));

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        businessId: user.businessId,
        createdAt: user.createdAt,
        role: user.role,
        avatarUrl: user.avatarUrl,
        emailPending: emailPending(user),
        senhaProvisoria: user.senhaProvisoria
      },
      business,
      diagnostic,
      access: await getAccessSummary(user)
    });
  })
);

/** Comparação anônima com lojas parecidas: os números da loja e a mediana do grupo (nunca de outra loja). */
router.get(
  '/benchmark',
  requireAuth,
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.json(await benchmarkFor(business, orders));
  })
);

export default router;
