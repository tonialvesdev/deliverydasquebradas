import type { Subscription, User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/repository';
import { activeStatus, latestPlan } from './access';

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

/** Promovido no painel por outro administrador (não depende de ADMIN_EMAILS). Funcionário de loja nunca é. */
export const adminByPanel = (user: Pick<User, 'adminGrantedBy' | 'teamRole'>) =>
  Boolean(user.adminGrantedBy) && !user.teamRole;

/**
 * Administrador principal: vem de ADMIN_EMAILS (configuração do servidor), não do painel. Ninguém tira este
 * acesso pelo painel, nem mexe na senha ou na verificação em duas etapas da conta dele.
 */
export const isPrincipalAdmin = (user: Pick<User, 'role' | 'adminGrantedBy' | 'teamRole'>) =>
  user.role === 'admin' && !adminByPanel(user);

/**
 * Quem pode gerar link de senha ou desligar a verificação em duas etapas de uma conta: qualquer administrador nas
 * contas comuns; na conta de um administrador, só o principal (e nunca na de outro principal). Assim um
 * administrador promovido não toma a conta de outro administrador.
 */
export function canTouchAccount(actor: User, target: User) {
  if (target.role !== 'admin' || actor.id === target.id) return true;
  return isPrincipalAdmin(actor) && !isPrincipalAdmin(target);
}

/**
 * A conta deixa de ser administradora: volta a ser cliente do tráfego pago (se o serviço estiver ativo)
 * ou uma conta comum, e some o registro de quem a promoveu.
 */
export function withoutAdmin(user: User, subscriptions: Subscription[]): User {
  const { role: _role, adminGrantedBy: _by, adminGrantedAt: _at, ...rest } = user;
  const traffic = activeStatus(
    latestPlan(
      subscriptions.filter((item) => item.userId === user.id),
      'traffic_management'
    )
  );
  return traffic ? { ...rest, role: 'traffic_client' } : (rest as User);
}

/**
 * Sincroniza o papel de administrador com ADMIN_EMAILS (roda ao iniciar o servidor).
 *
 * O cadastro é aberto e não confirma o e-mail: quem cadastrasse primeiro um e-mail da lista
 * viraria administrador de todas as lojas. Por isso só vira administrador a conta de dono que
 * já existia quando o e-mail entrou na lista: o caminho é criar a conta e depois colocar o
 * e-mail em ADMIN_EMAILS. Contas de funcionário (convite de uma loja) nunca viram administrador,
 * e quem sai da lista perde o papel. Quem foi promovido no painel continua administrador até
 * outro administrador tirar.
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

  const subscriptions = await readCollection<Subscription>('subscriptions');
  const late: string[] = [];
  await mutateCollection<User, undefined>('users', (users) => {
    let changed = false;
    const next = users.map((user) => {
      const since = seen.get(user.email);
      const eligible = since !== undefined && !user.teamRole && Date.parse(user.createdAt) <= since;
      const panel = adminByPanel(user);
      if (since !== undefined && !eligible && !user.teamRole && !panel) late.push(user.email);
      const admin = eligible || panel;
      if (admin === (user.role === 'admin')) return user;
      changed = true;
      if (admin) return { ...user, role: 'admin' as const };
      return withoutAdmin(user, subscriptions);
    });
    return changed ? { items: next, result: undefined } : null;
  });
  for (const email of late)
    console.warn(
      `[maispedido] ${email} está em ADMIN_EMAILS, mas a conta foi criada depois: não virou administrador. ` +
        'Se a conta é sua, tire o e-mail da lista, reinicie, coloque de novo e reinicie outra vez.'
    );
}

export class AdminChangeError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

/**
 * Um administrador torna outra pessoa administradora, com um clique no painel. Só vale para quem já tem conta
 * no sistema e não é funcionário de uma loja. A pessoa promovida ativa a verificação em duas etapas antes de
 * abrir o painel (como todo administrador).
 */
export async function promoteAdmin(actor: User, targetId: string, now = new Date()) {
  if (actor.role !== 'admin') throw new AdminChangeError('Só um administrador pode fazer isso.', 403);
  let problem: AdminChangeError | null = null;
  const promoted = await mutateCollection<User, User>('users', (users) => {
    const target = users.find((item) => item.id === targetId);
    if (!target) problem = new AdminChangeError('Conta não encontrada.', 404);
    else if (target.teamRole)
      problem = new AdminChangeError('Funcionário de uma loja não pode ser administrador do sistema.');
    else if (target.role === 'admin') problem = new AdminChangeError('Esta pessoa já é administradora.', 409);
    if (problem || !target) return null;
    const next: User = { ...target, role: 'admin', adminGrantedBy: actor.id, adminGrantedAt: now.toISOString() };
    return { items: users.map((item) => (item.id === target.id ? next : item)), result: next };
  });
  if (problem) throw problem;
  if (!promoted) throw new AdminChangeError('Não foi possível promover.', 500);
  return promoted;
}

/**
 * Tira o papel de administrador de quem foi promovido no painel. O administrador principal (ADMIN_EMAILS) só sai
 * pela configuração do servidor, e ninguém tira o próprio acesso (outro administrador faz isso), para o sistema
 * nunca ficar sem administrador por engano.
 */
export async function demoteAdmin(actor: User, targetId: string) {
  if (actor.role !== 'admin') throw new AdminChangeError('Só um administrador pode fazer isso.', 403);
  if (actor.id === targetId)
    throw new AdminChangeError('Você não pode tirar o seu próprio acesso. Peça a outro administrador.');
  const subscriptions = await readCollection<Subscription>('subscriptions');
  let problem: AdminChangeError | null = null;
  const demoted = await mutateCollection<User, User>('users', (users) => {
    const target = users.find((item) => item.id === targetId);
    if (!target) problem = new AdminChangeError('Conta não encontrada.', 404);
    else if (target.role !== 'admin') problem = new AdminChangeError('Esta pessoa não é administradora.', 409);
    else if (!adminByPanel(target))
      problem = new AdminChangeError(
        'Este é o administrador principal, definido na configuração do servidor. Ele não sai pelo painel.',
        409
      );
    if (problem || !target) return null;
    const next = withoutAdmin(target, subscriptions);
    return { items: users.map((item) => (item.id === target.id ? next : item)), result: next };
  });
  if (problem) throw problem;
  if (!demoted) throw new AdminChangeError('Não foi possível tirar o acesso.', 500);
  return demoted;
}
