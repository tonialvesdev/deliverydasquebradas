import { Router } from 'express';
import type { Business, Order, User } from '../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { runDiagnostic } from '../services/diagnosticService';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { validateBusinessUpdate } from '../validation/business';
import { validateOrdersCsv } from '../validation/orders';
import { wrap } from '../utils/asyncHandler';
import { authorizeAgent, consumeAgentUsage } from '../services/access';
import { teamContext } from '../services/team';
import { getSalesPeriodSummary } from '../services/salesPeriod';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';
import { recordActivity } from '../services/activity';
import { businessChangeSummary } from '../../src/utils/atividades';
import { storePhoneLocked } from '../services/numerosConfirmados';
import { syncStoreSlug } from './storefront';

const router = Router();

/** Estabelecimento da URL, se for o do usuário logado (dono ou funcionário). */
async function businessFor(req: AuthenticatedRequest) {
  const business = await currentBusiness(req.userId!);
  return business && business.id === req.params.id ? business : undefined;
}
const isoDay = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  '/:id/sales-period',
  requireAuth,
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    const fromTime = Date.parse(`${from}T12:00:00Z`);
    const toTime = Date.parse(`${to}T12:00:00Z`);
    if (
      !isoDay.test(from) ||
      !isoDay.test(to) ||
      !Number.isFinite(fromTime) ||
      !Number.isFinite(toTime) ||
      fromTime > toTime
    ) {
      return res.status(400).json({ message: 'Informe um período válido.' });
    }
    const days = Math.floor((toTime - fromTime) / 86_400_000) + 1;
    if (days > 366) return res.status(400).json({ message: 'Escolha um período de até 366 dias.' });

    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const orders = await readCollectionBy<Order>('orders', 'businessId', business.id);
    res.json(getSalesPeriodSummary(orders, from, to));
  })
);

// requireAuth vem sempre antes do handler envolvido: sem ele req.userId fica
// indefinido e toda atualização responderia "não encontrado".
router.put(
  '/:id',
  requireAuth,
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const validation = validateBusinessUpdate(req.body);
    if (!validation.value) return res.status(400).json({ message: validation.message });

    // A leitura, a alteração e a gravação acontecem dentro da mesma seção crítica,
    // para que duas atualizações simultâneas não se sobrescrevam.
    const allowed = await businessFor(req);
    if (!allowed) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    // WhatsApp confirmado por código só muda por outro código (Conta → Perfil).
    if (storePhoneLocked(allowed, validation.value.whatsapp))
      return res.status(409).json({
        message: 'O WhatsApp da loja está confirmado. Para trocar, use "Trocar número" em Conta → Perfil.'
      });
    const business = await mutateCollection<Business, Business | null>('businesses', (businesses) => {
      const index = businesses.findIndex((item) => item.id === allowed.id);
      if (index < 0) return null;
      const updated = { ...businesses[index], ...validation.value, updatedAt: new Date().toISOString() } as Business;
      const next = [...businesses];
      next[index] = updated;
      return { items: next, result: updated };
    });

    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });

    // Nome novo, endereço do cardápio novo (o antigo continua abrindo o cardápio).
    await syncStoreSlug(allowed, business);
    const changes = businessChangeSummary(allowed, business);
    if (changes) await recordActivity(req, 'settings.business', changes);
    res.json({ business, diagnostic: await runDiagnostic(business) });
  })
);

router.post(
  '/:id/diagnostics',
  requireAuth,
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const user = (await readCollection<User>('users')).find((item) => item.id === req.userId);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    const access = await authorizeAgent(user, 'delivery_diagnostic');
    if (!access.allowed) return res.status(access.status).json({ message: access.message });
    await consumeAgentUsage((await teamContext(user)).owner.id, 'delivery_diagnostic');
    res.json(await runDiagnostic(business));
  })
);

router.post(
  '/:id/orders/import',
  requireAuth,
  requirePermission('reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const validation = validateOrdersCsv(req.body?.csv, business.id);
    if ('message' in validation) return res.status(400).json(validation);
    if (validation.orders.length === 0)
      return res
        .status(400)
        .json({ message: 'Nenhuma linha válida foi encontrada no CSV.', issues: validation.issues.slice(0, 10) });
    await mutateCollection<Order, undefined>('orders', (orders) => ({
      items: [...orders, ...validation.orders],
      result: undefined
    }));
    res.status(201).json({
      imported: validation.orders.length,
      skipped: validation.issues.length,
      issues: validation.issues.slice(0, 10),
      diagnostic: await runDiagnostic(business)
    });
  })
);

export default router;
