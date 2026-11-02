import type { User } from '../../src/types';
import { mutateCollection } from '../database/repository';

/** E-mails de administradores do sistema (variável ADMIN_EMAILS, separados por vírgula). */
export const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? '')
    .split(/[,;\s]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

export const isAdminEmail = (email: string) => adminEmails().includes(email.trim().toLowerCase());

/** Dá o papel de administrador às contas listadas em ADMIN_EMAILS que já existem. */
export async function ensureAdmins() {
  const emails = adminEmails();
  if (!emails.length) return;
  await mutateCollection<User, undefined>('users', (users) => {
    let changed = false;
    const next = users.map((user) => {
      if (!emails.includes(user.email) || user.role === 'admin') return user;
      changed = true;
      return { ...user, role: 'admin' as const };
    });
    return changed ? { items: next, result: undefined } : null;
  });
}
