import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Business, User } from '../../src/types';
import { isTeamRole, ROLE_INFO, type TeamRole } from '../../src/config/equipe';
import { recordActivity } from '../services/activity';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requirePermission, teamRoleOf } from '../services/team';
import { createPasswordReset, publicOrigin } from '../auth/passwordReset';
import { wrap } from '../utils/asyncHandler';

/** Equipe do estabelecimento: o dono cadastra funcionários e escolhe o papel de cada um. */
const router = Router();
router.use(requireAuth, requirePermission('team'));

/** O convite vale 7 dias: tempo para o funcionário abrir o link e criar a senha. */
const INVITE_TTL_MS = 7 * 86_400_000;
const MAX_MEMBERS = 30;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

type Member = {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  createdAt: string;
  pending: boolean;
  isYou: boolean;
};

async function context(req: AuthenticatedRequest) {
  const [me] = await readCollectionBy<User>('users', 'id', req.userId!);
  const [business] = me ? await readCollectionBy<Business>('businesses', 'id', me.businessId) : [];
  return { me, business };
}

const memberOf = (user: User, business: Business, meId: string): Member => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: teamRoleOf(user, business),
  createdAt: user.createdAt,
  pending: !user.password,
  isYou: user.id === meId
});

const inviteLink = async (req: AuthenticatedRequest, userId: string) =>
  `${publicOrigin(req)}/redefinir-senha/${await createPasswordReset(userId, new Date(), INVITE_TTL_MS)}?convite=1`;

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { me, business } = await context(req);
    if (!me || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const users = await readCollectionBy<User>('users', 'businessId', business.id);
    const members = users
      .map((user) => memberOf(user, business, me.id))
      .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.name.localeCompare(b.name, 'pt-BR')));
    res.json({ members });
  })
);

/** Cadastra o funcionário sem senha e devolve o link para ele criar a dele. */
router.post(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { me, business } = await context(req);
    if (!me || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const name = text(req.body?.name, 80);
    const email = text(req.body?.email, 120).toLowerCase();
    const role = req.body?.role;
    if (name.length < 2) return res.status(400).json({ message: 'Informe o nome do funcionário.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res.status(400).json({ message: 'Informe um e-mail válido. É com ele que o funcionário vai entrar.' });
    if (!isTeamRole(role)) return res.status(400).json({ message: 'Escolha o papel: gerente, atendente ou cozinha.' });
    const now = new Date().toISOString();
    const outcome = await mutateCollection<User, User | { message: string; status: number }>('users', (users) => {
      if (users.some((user) => user.email === email))
        return {
          items: users,
          result: { status: 409, message: 'Este e-mail já tem uma conta no Delivery das Quebradas. Use outro e-mail.' }
        };
      if (users.filter((user) => user.businessId === business.id).length >= MAX_MEMBERS)
        return { items: users, result: { status: 409, message: `O limite é de ${MAX_MEMBERS} pessoas na equipe.` } };
      const member: User = { id: randomUUID(), name, email, businessId: business.id, createdAt: now, teamRole: role };
      return { items: [...users, member], result: member };
    });
    if (!outcome) return res.status(500).json({ message: 'Não foi possível cadastrar.' });
    if ('status' in outcome) return res.status(outcome.status).json({ message: outcome.message });
    await recordActivity(req, 'team.invite', `${outcome.name} · ${ROLE_INFO[role].name}`);
    res
      .status(201)
      .json({ member: memberOf(outcome, business, me.id), link: await inviteLink(req, outcome.id), expiresInDays: 7 });
  })
);

/** Troca o papel de um funcionário (o dono continua dono). */
router.put(
  '/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { me, business } = await context(req);
    if (!me || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const role = req.body?.role;
    if (!isTeamRole(role)) return res.status(400).json({ message: 'Papel inválido.' });
    if (req.params.id === business.userId)
      return res.status(400).json({ message: 'O dono do estabelecimento não muda de papel.' });
    const updated = await mutateCollection<User, User>('users', (users) => {
      const index = users.findIndex((user) => user.id === req.params.id && user.businessId === business.id);
      if (index < 0) return null;
      const next = [...users];
      next[index] = { ...users[index], teamRole: role };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Funcionário não encontrado.' });
    await recordActivity(req, 'team.role', `${updated.name} passou a ${ROLE_INFO[role].name}`);
    res.json({ member: memberOf(updated, business, me.id) });
  })
);

/** Link novo para criar a senha (convite vencido ou senha esquecida). */
router.post(
  '/:id/link',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { me, business } = await context(req);
    if (!me || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [member] = await readCollectionBy<User>('users', 'id', String(req.params.id));
    if (!member || member.businessId !== business.id || member.id === business.userId)
      return res.status(404).json({ message: 'Funcionário não encontrado.' });
    await recordActivity(req, 'team.link', member.name);
    res.json({ link: await inviteLink(req, member.id), expiresInDays: 7 });
  })
);

/** Remove o funcionário: o acesso dele acaba na hora (a sessão deixa de valer). */
router.delete(
  '/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { me, business } = await context(req);
    if (!me || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (req.params.id === business.userId || req.params.id === me.id)
      return res.status(400).json({ message: 'O dono não pode ser removido da equipe.' });
    const [doomed] = await readCollectionBy<User>('users', 'id', String(req.params.id));
    const removed = await mutateCollection<User, true>('users', (users) => {
      const index = users.findIndex((user) => user.id === req.params.id && user.businessId === business.id);
      if (index < 0) return null;
      return { items: users.filter((_, i) => i !== index), result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Funcionário não encontrado.' });
    await recordActivity(req, 'team.remove', doomed?.name ?? '');
    res.status(204).end();
  })
);

export default router;
