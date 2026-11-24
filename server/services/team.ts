import type { NextFunction, Response } from 'express';
import type { Business, User } from '../../src/types';
import { can, ROLE_PERMISSIONS, type Permission, type TeamRole } from '../../src/config/equipe';
import { readCollectionBy } from '../database/repository';
import type { AuthenticatedRequest } from '../middleware/requireAuth';
import { activeBusinessId } from './lojaAtiva';

/** Papel do usuário no estabelecimento: quem criou o estabelecimento é o dono. */
export function teamRoleOf(
  user: Pick<User, 'id' | 'teamRole'>,
  business: Pick<Business, 'userId'> | undefined
): TeamRole {
  if (business && business.userId === user.id) return 'owner';
  return user.teamRole ?? 'owner';
}

export type TeamContext = {
  user: User;
  business: Business | undefined;
  owner: User;
  role: TeamRole;
  permissions: Permission[];
};

/**
 * Usuário logado, o estabelecimento e o dono dele. Para o funcionário, plano,
 * limites e cobrança são os do dono.
 */
export async function teamContext(user: User): Promise<TeamContext> {
  const [business] = await readCollectionBy<Business>('businesses', 'id', activeBusinessId(user));
  const role = teamRoleOf(user, business);
  let owner = user;
  if (role !== 'owner' && business) {
    const [found] = await readCollectionBy<User>('users', 'id', business.userId);
    if (found) owner = found;
  }
  return { user, business, owner, role, permissions: ROLE_PERMISSIONS[role] };
}

/** Middleware: segue se o usuário tem pelo menos uma das permissões (403 se não). */
export function requirePermission(...needed: Permission[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
      if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
      const context = await teamContext(user);
      if (can(context.permissions, ...needed)) return next();
      res.status(403).json({
        message: 'Seu usuário não tem acesso a esta área. Peça ao dono do estabelecimento.',
        code: 'permission_required'
      });
    } catch (error) {
      next(error);
    }
  };
}

/** Confere permissão dentro de uma rota (para regras que dependem do que foi enviado). */
export async function hasPermission(userId: string, ...needed: Permission[]) {
  const [user] = await readCollectionBy<User>('users', 'id', userId);
  return Boolean(user) && can((await teamContext(user)).permissions, ...needed);
}
