import type { NextFunction, Request, Response } from 'express';
import { getSessionUserId } from '../auth/session';

export interface AuthenticatedRequest extends Request { userId?: string; }

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const userId = getSessionUserId(req.header('x-session-token'));
  if (!userId) return res.status(401).json({ message: 'Sua sessão expirou. Entre novamente.' });
  req.userId = userId;
  next();
}
