import type { NextFunction, Request, Response } from 'express';
import type { Business, User } from '../../src/types';
import { getSession } from '../auth/session';
import { findOne } from '../database/repository';
import { canOpenStore, runWithActiveStore } from '../services/lojaAtiva';

export interface AuthenticatedRequest extends Request {
  userId?: string;
  /** Acesso de suporte: o administrador da Delivery das Quebradas que está dentro da conta. */
  supportBy?: { id: string; name: string };
}

/**
 * No acesso de suporte, o que é só do dono da conta fica de fora: senha, e-mail, verificação em duas etapas,
 * privacidade (exportar ou apagar dados), cópias de segurança, cobrança e o painel de administração.
 */
const SUPPORT_BLOCKED =
  /^\/api\/(security|privacy|backup|admin|access\/admin|auth\/(password|email)|billing\/(checkout|cancel))(\/|$)/;
export const blockedInSupport = (path: string) => SUPPORT_BLOCKED.test(path);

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
      if (session.supportBy) return checkSupport(req, res, session.supportBy, session.issuedAt, user, next);
      req.userId = session.userId;
      return continueWithStore(req, user, next);
    })
    .catch(next);
}

/** Acesso de suporte: quem abriu ainda é administrador e a rota não é das que ficam só com o dono. */
function checkSupport(
  req: AuthenticatedRequest,
  res: Response,
  adminId: string,
  issuedAt: number,
  user: User,
  next: NextFunction
) {
  return findOne<User>('users', adminId).then((admin) => {
    if (!admin || admin.role !== 'admin') return expired(res);
    if (admin.passwordChangedAt && issuedAt < Date.parse(admin.passwordChangedAt)) return expired(res);
    if (blockedInSupport(req.originalUrl.split('?')[0]))
      return res
        .status(403)
        .json({ message: 'No acesso de suporte isso fica só com o dono da conta.', code: 'support_blocked' });
    req.userId = user.id;
    req.supportBy = { id: admin.id, name: admin.name?.trim() || 'Suporte' };
    return continueWithStore(req, user, next);
  });
}

/** Outra loja do mesmo dono aberta neste aparelho: vale só se a loja for dele. */
function continueWithStore(req: AuthenticatedRequest, user: User, next: NextFunction) {
  const storeId = req.header('x-store-id')?.trim().slice(0, 80);
  if (!storeId || storeId === user.businessId) return next();
  return findOne<Business>('businesses', storeId).then((business) =>
    canOpenStore(user, business) ? runWithActiveStore({ userId: user.id, businessId: storeId }, () => next()) : next()
  );
}
