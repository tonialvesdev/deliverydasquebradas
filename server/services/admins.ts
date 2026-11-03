import type { User } from '../../src/types';
import { mutateCollection } from '../database/repository';

/** E-mails de administradores do sistema (variável ADMIN_EMAILS, separados por vírgula). */
export const adminEmails = () =>
  (process.env.ADMIN_EMAILS ?? '')
    .split(/[,;\s]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

export const isAdminEmail = (email: string) => adminEmails().includes(email.trim().toLowerCase());

/** Quando cada e-mail entrou em ADMIN_EMAILS. Sair da lista apaga o registro; voltar conta de novo. */
type AdminEmailSeen = { id: string; email: string; since: string };
const SEEN = 'admin-emails-seen';

/**
 * Sincroniza o papel de administrador com ADMIN_EMAILS (roda ao iniciar o servidor).
 *
 * O cadastro é aberto e não confirma o e-mail: quem cadastrasse primeiro um e-mail da lista
 * viraria administrador de todas as lojas. Por isso só vira administrador a conta de dono que
 * já existia quando o e-mail entrou na lista: o caminho é criar a conta e depois colocar o
 * e-mail em ADMIN_EMAILS. Contas de funcionário (convite de uma loja) nunca viram administrador,
 * e quem sai da lista perde o papel.
 */
export async function ensureAdmins(now = new Date()) {
  const emails = adminEmails();
  const seen = await mutateCollection<AdminEmailSeen, Map<string, number>>(SEEN, (items) => {
    const kept = items.filter((item) => emails.includes(item.email));
    const added = emails
      .filter((email) => !kept.some((item) => item.email === email))
      .map((email) => ({ id: email, email, since: now.toISOString() }));
    const next = [...kept, ...added];
    const result = new Map(next.map((item) => [item.email, Date.parse(item.since)]));
    return { items: next, result };
  });
  if (!seen) return;

  const late: string[] = [];
  await mutateCollection<User, undefined>('users', (users) => {
    let changed = false;
    const next = users.map((user) => {
      const since = seen.get(user.email);
      const eligible = since !== undefined && !user.teamRole && Date.parse(user.createdAt) <= since;
      if (since !== undefined && !eligible && !user.teamRole) late.push(user.email);
      if (eligible === (user.role === 'admin')) return user;
      changed = true;
      if (eligible) return { ...user, role: 'admin' as const };
      const { role: _role, ...rest } = user;
      return rest as User;
    });
    return changed ? { items: next, result: undefined } : null;
  });
  for (const email of late)
    console.warn(
      `[maispedido] ${email} está em ADMIN_EMAILS, mas a conta foi criada depois: não virou administrador. ` +
        'Se a conta é sua, tire o e-mail da lista, reinicie, coloque de novo e reinicie outra vez.'
    );
}
