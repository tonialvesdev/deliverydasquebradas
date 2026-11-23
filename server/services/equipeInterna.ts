import { randomUUID } from 'node:crypto';
import type { NextFunction, Response } from 'express';
import type { User } from '../../src/types';
import { staffAreas, type StaffArea } from '../../src/config/equipeInterna';
import { findOne, mutateCollection } from '../database/repository';
import type { AuthenticatedRequest } from '../middleware/requireAuth';

/** Quem está pedindo e o que pode abrir no painel de administração. */
export async function staffOf(userId: string) {
  const user = await findOne<User>('users', userId);
  return { user, areas: staffAreas(user) };
}

/** Só passa quem tem a área (o administrador tem todas). Guarda o usuário em res.locals.staff. */
export const requireStaffArea =
  (...areas: StaffArea[]) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const staff = await staffOf(req.userId!);
    if (!areas.some((area) => staff.areas.includes(area)))
      return res.status(403).json({ message: 'Sua função não tem acesso a esta área.' });
    res.locals.staff = staff;
    next();
  };

type AuditEntry = { id: string; userId: string; email: string; action: string; detail: string; at: string };
const AUDIT = 'admin-audit';
const AUDIT_MAX = 2000;

/** Registro do que a equipe interna fez (consultas ao banco, cadastros, remoções). */
export async function audit(user: User | undefined, action: string, detail = '') {
  const entry: AuditEntry = {
    id: randomUUID(),
    userId: user?.id ?? '',
    email: user?.email ?? '',
    action,
    detail: detail.slice(0, 200),
    at: new Date().toISOString()
  };
  await mutateCollection<AuditEntry, true>(AUDIT, (items) => ({
    items: [...items, entry].slice(-AUDIT_MAX),
    result: true
  })).catch(() => undefined);
}
