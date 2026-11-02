import type { NextFunction, Request, Response } from 'express';
import type { User } from '../../src/types';
import { getSession } from '../auth/session';
import { findOne } from '../database/repository';

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

const expired = (res: Response) => res.status(401).json({ message: 'Sua sessão expirou. Entre novamente.' });

/**
 * Sessão válida e de um usuário que ainda existe. Sessões abertas antes da última
 * troca de senha deixam de valer: trocar a senha tira o acesso de quem a roubou.
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const session = getSession(req.header('x-session-token'));
  if (!session) return expired(res);
  findOne<User & { id: string }>('users', session.userId)
    .then((user) => {
      if (!user) return expired(res);
      // A sessão nova devolvida pela própria troca de senha é criada depois dela e continua valendo.
      if (user.passwordChangedAt && session.issuedAt < Date.parse(user.passwordChangedAt)) return expired(res);
      req.userId = session.userId;
      next();
    })
    .catch(next);
}
