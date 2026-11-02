import { Router } from 'express';
import type { MetaLead, User } from '../../src/types';
import { readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import {
  connectMetaIntegration,
  disconnectMetaIntegration,
  getMetaIntegrationStatus,
  normalizeMetaId,
  sendMetaCrmEvent
} from '../services/meta';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';

const router = Router();

async function businessIdFor(req: AuthenticatedRequest) {
  return (await readCollection<User>('users')).find((item) => item.id === req.userId)?.businessId || '';
}

router.get(
  '/status',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    res.json(await getMetaIntegrationStatus(businessId));
  })
);

router.post(
  '/connect',
  requireAuth,
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    const pixelId = normalizeMetaId(req.body?.pixelId);
    const pageId = normalizeMetaId(req.body?.pageId || '');
    const accessToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (!pixelId || !accessToken)
      return res.status(400).json({ message: 'Informe o Pixel/Dataset e o token da Meta.' });
    try {
      res.json(await connectMetaIntegration({ businessId, pixelId, pageId, accessToken }));
    } catch (error) {
      res
        .status(502)
        .json({ message: error instanceof Error ? error.message : 'Não foi possível conectar a conta Meta.' });
    }
  })
);

router.delete(
  '/connection',
  requireAuth,
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    res.json(await disconnectMetaIntegration(businessId));
  })
);

router.get(
  '/leads',
  requireAuth,
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    const leads = (await readCollection<MetaLead>('meta-leads'))
      .filter((lead) => lead.businessId === businessId)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    res.json(leads.slice(0, 100));
  })
);

router.post(
  '/events',
  requireAuth,
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    const eventName = typeof req.body?.eventName === 'string' ? req.body.eventName.trim() : '';
    const leadId = typeof req.body?.leadId === 'string' ? req.body.leadId.trim() : '';
    const value = req.body?.value === undefined ? undefined : Number(req.body.value);
    const currency = typeof req.body?.currency === 'string' ? req.body.currency.trim().toUpperCase() : undefined;
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (!eventName || !leadId || (value !== undefined && (!Number.isFinite(value) || value < 0))) {
      return res.status(400).json({ message: 'Informe um evento, um lead e um valor válido.' });
    }
    try {
      res.json(await sendMetaCrmEvent(businessId, { eventName, leadId, value, currency }));
    } catch (error) {
      res
        .status(502)
        .json({ message: error instanceof Error ? error.message : 'Não foi possível enviar a conversão à Meta.' });
    }
  })
);

export default router;
