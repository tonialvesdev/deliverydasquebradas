import { Router } from 'express';
import type { MetaLead, User } from '../../src/types';
import { findOne, readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import {
  connectMetaIntegration,
  disconnectMetaIntegration,
  getMetaIntegrationStatus,
  normalizeMetaId,
  removeMetaConversionsToken,
  sendMetaCrmEvent,
  sendMetaTestEvent
} from '../services/meta';
import { safeSourceUrl } from '../services/metaConversions';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';
import { requireFeature } from '../services/access';

const router = Router();

async function businessIdFor(req: AuthenticatedRequest) {
  return (req.userId ? await findOne<User>('users', req.userId) : undefined)?.businessId || '';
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
  requireFeature('pixel'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    const pixelId = normalizeMetaId(req.body?.pixelId);
    const pageId = normalizeMetaId(req.body?.pageId || '');
    const accessToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
    const testEventCode = typeof req.body?.testEventCode === 'string' ? req.body.testEventCode : '';
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (!pixelId) return res.status(400).json({ message: 'Informe o ID do Pixel/Dataset.' });
    try {
      res.json(await connectMetaIntegration({ businessId, pixelId, pageId, accessToken, testEventCode }));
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

/** Tira o token da Conversions API; o Pixel continua no cardápio. */
router.delete(
  '/conversions-token',
  requireAuth,
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    res.json(await removeMetaConversionsToken(businessId));
  })
);

/** Evento de teste pelo servidor: confere se o token e o Pixel estão certos. */
router.post(
  '/test-event',
  requireAuth,
  requirePermission('marketing', 'customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    try {
      const result = await sendMetaTestEvent(businessId, {
        ip: req.ip,
        userAgent: req.get('user-agent') || undefined,
        eventSourceUrl: safeSourceUrl(req.body?.eventSourceUrl)
      });
      res.json({ ...result, status: await getMetaIntegrationStatus(businessId) });
    } catch (error) {
      res
        .status(502)
        .json({ message: error instanceof Error ? error.message : 'A Meta não aceitou o evento de teste.' });
    }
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
