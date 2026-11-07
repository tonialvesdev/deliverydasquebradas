import { Router } from 'express';
import { emailPending } from '../auth/emailConfirmation';
import type { Business, Diagnostic, User } from '../../src/types';
import { readCollection } from '../database/repository';
import { runDiagnostic } from '../services/diagnosticService';
import { getAccessSummary } from '../services/access';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';

const router = Router();

router.get(
  '/',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = (await readCollection<User>('users')).find((item) => item.id === req.userId);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });

    const business = (await readCollection<Business>('businesses')).find((item) => item.id === user.businessId);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });

    const diagnostic =
      (await readCollection<Diagnostic>('diagnostics')).find((item) => item.businessId === business.id) ||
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
