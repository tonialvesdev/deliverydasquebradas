import { Router } from 'express';
import type { User } from '../../src/types';
import { mutateCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';

const router = Router();
const avatarPattern = /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/;

router.put(
  '/',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const avatarUrl = req.body?.avatarUrl;
    if (typeof avatarUrl !== 'string' || avatarUrl.length > 700_000 || (avatarUrl && !avatarPattern.test(avatarUrl))) {
      return res.status(400).json({ message: 'Escolha uma imagem JPG, PNG ou WebP válida.' });
    }

    const user = await mutateCollection<User, User | null>('users', (users) => {
      const index = users.findIndex((item) => item.id === req.userId);
      if (index < 0) return null;
      const updated = { ...users[index], avatarUrl: avatarUrl || undefined };
      const next = [...users];
      next[index] = updated;
      return { items: next, result: updated };
    });

    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        businessId: user.businessId,
        createdAt: user.createdAt,
        role: user.role,
        avatarUrl: user.avatarUrl
      }
    });
  })
);

export default router;
