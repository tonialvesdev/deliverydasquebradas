import { Router } from 'express';
import type { AgentId, Subscription, SubscriptionPlanId, SubscriptionStatus, User } from '../../src/types';
import { randomUUID } from 'node:crypto';
import { mutateCollection, readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { getAccessSummary, planDetails } from '../services/access';
import { wrap } from '../utils/asyncHandler';
import { createPasswordReset, resetLink, RESET_TTL_MS } from '../auth/passwordReset';

const router = Router();
const statuses: SubscriptionStatus[] = ['pending', 'active', 'past_due', 'cancelled', 'expired'];
const planIds: SubscriptionPlanId[] = ['traffic_management', 'crm_ai'];

async function currentUser(userId: string) {
  return (await readCollection<User>('users')).find((item) => item.id === userId);
}

router.get('/', requireAuth, wrap(async (req: AuthenticatedRequest, res) => {
  const user = await currentUser(req.userId!);
  if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
  res.json({ plans: planDetails, access: await getAccessSummary(user) });
}));

router.post('/interest', requireAuth, wrap(async (_req, res) => {
  // Integração de pagamento ainda não existe: não cria nem ativa assinatura.
  res.status(202).json({ message: 'Recebemos seu interesse no CRM AI. A contratação será confirmada após a integração de pagamentos.' });
}));

router.get('/admin/users', requireAuth, wrap(async (req: AuthenticatedRequest, res) => {
  const admin = await currentUser(req.userId!);
  if (admin?.role !== 'admin') return res.status(403).json({ message: 'Acesso administrativo necessário.' });
  const users = await readCollection<User>('users');
  const subscriptions = await readCollection<Subscription>('subscriptions');
  res.json({ users: users.map(({ password, ...user }) => ({ ...user, subscriptions: subscriptions.filter((item) => item.userId === user.id) })) });
}));

router.put('/admin/users/:userId/subscriptions/:planId', requireAuth, wrap(async (req: AuthenticatedRequest, res) => {
  const admin = await currentUser(req.userId!);
  if (admin?.role !== 'admin') return res.status(403).json({ message: 'Acesso administrativo necessário.' });
  const planId = req.params.planId as SubscriptionPlanId;
  const userId = String(req.params.userId);
  const status = req.body?.status as SubscriptionStatus;
  if (!planIds.includes(planId) || !statuses.includes(status)) return res.status(400).json({ message: 'Plano ou status inválido.' });
  if (!(await currentUser(userId))) return res.status(404).json({ message: 'Usuário não encontrado.' });
  const now = new Date().toISOString();
  const subscription = await mutateCollection<Subscription, Subscription>('subscriptions', (items) => {
    const index = items.findIndex((item) => item.userId === userId && item.planId === planId);
    const limits = req.body?.limits && typeof req.body.limits === 'object' ? req.body.limits as Partial<Record<AgentId, number>> : undefined;
    const base = { userId, planId, status, limits, currentPeriodEndsAt: req.body?.currentPeriodEndsAt, updatedAt: now };
    if (index < 0) {
      const created: Subscription = { id: randomUUID(), ...base, createdAt: now, startedAt: status === 'active' ? now : undefined };
      return { items: [...items, created], result: created };
    }
    const next = [...items]; next[index] = { ...next[index], ...base, limits: limits ?? next[index].limits, cancelledAt: status === 'cancelled' ? now : next[index].cancelledAt };
    return { items: next, result: next[index] };
  });
  if (planId === 'traffic_management') {
    await mutateCollection<User, undefined>('users', (items) => ({
      items: items.map((user) => user.id !== userId || user.role === 'admin' ? user : { ...user, role: status === 'active' ? 'traffic_client' : 'user' }),
      result: undefined,
    }));
  }
  res.json({ subscription });
}));

/** Suporte: link de redefinição de senha para enviar ao cliente (WhatsApp, e-mail). Vale 1 hora. */
router.post('/admin/users/:userId/password-link', requireAuth, wrap(async (req: AuthenticatedRequest, res) => {
  const admin = await currentUser(req.userId!);
  if (admin?.role !== 'admin') return res.status(403).json({ message: 'Acesso administrativo necessário.' });
  const user = await currentUser(String(req.params.userId));
  if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
  const token = await createPasswordReset(user.id);
  res.json({ link: resetLink(req, token), expiresInMinutes: RESET_TTL_MS / 60_000 });
}));

export default router;
