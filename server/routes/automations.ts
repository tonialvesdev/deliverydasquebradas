import { Router } from 'express';
import { publicOrigin } from '../auth/passwordReset';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireFeature } from '../services/access';
import { automationLog, automationSettingsFor, automationStats, saveAutomationSettings } from '../services/automations';
import { currentBusiness } from '../services/currentBusiness';
import { emailConfigured } from '../services/email';
import { recordActivity } from '../services/activity';
import { requirePermission } from '../services/team';
import { getConnectionForBusiness } from '../services/whatsapp';
import { wrap } from '../utils/asyncHandler';
import { automationDefinition, type AutomationKind } from '../../src/utils/automacoes';

/** Automações do CRM: configuração, resultados dos últimos 30 dias e os últimos envios. */
const router = Router();
router.use(requireAuth, requirePermission('customers'), requireFeature('crm'));

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [settings, stats, log, connection] = await Promise.all([
      automationSettingsFor(business.id),
      automationStats(business.id),
      automationLog(business.id),
      getConnectionForBusiness(business.id)
    ]);
    const { id: _id, businessId: _businessId, origin: _origin, ...publicSettings } = settings;
    res.json({
      settings: publicSettings,
      stats,
      recent: log.slice(0, 30),
      whatsappConnected: Boolean(connection),
      emailConfigured: emailConfigured()
    });
  })
);

router.put(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const before = await automationSettingsFor(business.id);
    const saved = await saveAutomationSettings(business.id, req.body, publicOrigin(req));
    const changes = Object.entries(saved.kinds)
      .filter(([kind, config]) => before.kinds[kind as keyof typeof before.kinds].enabled !== config.enabled)
      .map(
        ([kind, config]) =>
          `${automationDefinition(kind as AutomationKind).label}: ${config.enabled ? 'ligada' : 'desligada'}`
      );
    await recordActivity(req, 'settings.automations', changes.join(' · ') || 'textos e regras');
    const { id: _id, businessId: _businessId, origin: _origin, ...publicSettings } = saved;
    res.json(publicSettings);
  })
);

export default router;
