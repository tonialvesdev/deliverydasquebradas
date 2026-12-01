import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Business, User } from '../../src/types';
import { findOne, mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { activeBusinessId, storeLimitOf } from '../services/lojaAtiva';
import { wrap } from '../utils/asyncHandler';

/**
 * Várias lojas na mesma conta (só o dono). Cada loja tem cardápio, pedidos, caixa e WhatsApp próprios; o plano é
 * o da conta. Quantas lojas a conta pode ter é liberado pelo administrador (padrão 1).
 */
const router = Router();
router.use(requireAuth);

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

async function ownerOf(req: AuthenticatedRequest) {
  const user = await findOne<User>('users', req.userId!);
  // Funcionário fica na loja dele; equipe interna não tem loja.
  if (!user || user.teamRole || user.staffRole) return null;
  return user;
}

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await ownerOf(req);
    if (!user) return res.json({ stores: [], activeId: '', limit: 1, canSwitch: false });
    const stores = (await readCollectionBy<Business>('businesses', 'userId', user.id)).sort((a, b) =>
      a.id === user.businessId ? -1 : b.id === user.businessId ? 1 : a.createdAt.localeCompare(b.createdAt)
    );
    res.json({
      stores: stores.map((store) => ({
        id: store.id,
        name: store.name,
        city: store.city,
        main: store.id === user.businessId
      })),
      activeId: activeBusinessId(user),
      limit: storeLimitOf(user),
      canSwitch: true
    });
  })
);

router.post(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await ownerOf(req);
    if (!user) return res.status(403).json({ message: 'Só o dono da conta pode criar outra loja.' });
    const name = text(req.body?.name, 80);
    if (name.length < 2) return res.status(400).json({ message: 'Informe o nome da nova loja.' });
    const now = new Date().toISOString();
    const business: Business = {
      id: randomUUID(),
      userId: user.id,
      name,
      segment: text(req.body?.segment, 60),
      city: text(req.body?.city, 80),
      state: text(req.body?.state, 2).toUpperCase(),
      description: '',
      averageTicket: 0,
      monthlyRevenue: 0,
      monthlyOrders: 0,
      monthlyAdsInvestment: 0,
      mainSalesChannel: '',
      secondarySalesChannels: [],
      instagram: '',
      whatsapp: '',
      website: '',
      goal: '',
      createdAt: now,
      updatedAt: now
    };
    // Limite conferido dentro da transação: dois cliques ao mesmo tempo não passam do limite.
    const created = await mutateCollection<Business, Business | 'limit'>('businesses', (items) => {
      const owned = items.filter((item) => item.userId === user.id).length;
      if (owned >= storeLimitOf(user)) return { items, result: 'limit' };
      return { items: [...items, business], result: business };
    });
    if (created === 'limit')
      return res.status(403).json({
        message:
          storeLimitOf(user) === 1
            ? 'Sua conta tem 1 loja. Para abrir outra, fale com o suporte do Delivery das Quebradas e peça a liberação.'
            : `Sua conta já tem as ${storeLimitOf(user)} lojas liberadas. Para abrir mais, fale com o suporte.`,
        code: 'store_limit'
      });
    res.status(201).json({ id: business.id, name: business.name, city: business.city, main: false });
  })
);

export default router;
