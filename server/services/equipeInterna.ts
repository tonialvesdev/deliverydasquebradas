import { randomUUID } from 'node:crypto';
import type { NextFunction, Response } from 'express';
import type { User } from '../../src/types';
import { staffAreas, type StaffArea } from '../../src/config/equipeInterna';
import { findOne, mutateCollection } from '../database/repository';
import { twoFactorEnabled } from '../auth/twoFactor';
import type { AuthenticatedRequest } from '../middleware/requireAuth';

/**
 * Verificação em duas etapas obrigatória para quem vê todas as lojas ou o banco: administrador e dev backend.
 * Sem ela, a pessoa entra no painel de administração só para ativar a verificação.
 */
export const requiresTwoFactor = (user: Pick<User, 'role' | 'staffRole'>) =>
  user.role === 'admin' || user.staffRole === 'backend';

/** Quem está pedindo e o que pode abrir no painel de administração. */
export async function staffOf(userId: string) {
  const user = await findOne<User>('users', userId);
  const areas = staffAreas(user);
  const needsTwoFactor = Boolean(user && areas.length && requiresTwoFactor(user) && !(await twoFactorEnabled(user.id)));
  return { user, areas: needsTwoFactor ? ([] as typeof areas) : areas, needsTwoFactor };
}

/** Só passa quem tem a área (o administrador tem todas). Guarda o usuário em res.locals.staff. */
export const requireStaffArea =
  (...areas: StaffArea[]) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const staff = await staffOf(req.userId!);
    if (staff.needsTwoFactor)
      return res.status(403).json({
        message: 'Ative a verificação em duas etapas para usar o painel de administração.',
        code: 'two_factor_required'
      });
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
