import { Router } from 'express';
import { emailPending } from '../auth/emailConfirmation';
import type { Business, Diagnostic, User } from '../../src/types';
import { findOne, readCollectionBy } from '../database/repository';
import { runDiagnostic } from '../services/diagnosticService';
import { getAccessSummary } from '../services/access';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';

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
        emailPending: emailPending(user)
      },
      business,
      diagnostic,
      access: await getAccessSummary(user)
    });
  })
);

export default router;
