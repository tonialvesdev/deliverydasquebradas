import { Router } from 'express';
import type { Business } from '../../src/types';
import { mutateCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { recordActivity } from '../services/activity';
import { currentBusiness } from '../services/currentBusiness';
import { reportState, sendDailyReport } from '../services/gestorDante';
import { confirmPhoneCode, PhoneError, requestPhoneCode, type PhoneKind } from '../services/numerosConfirmados';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';

/**
 * WhatsApp da loja e do responsável (Conta → Perfil): os dois só mudam com código pelo WhatsApp,
 * e o do responsável recebe do Dante o resumo do dia e os cancelamentos.
 */
const router = Router();
router.use(requireAuth, requirePermission('settings'));

const kindOf = (value: unknown): PhoneKind | null => (value === 'store' || value === 'owner' ? value : null);

function view(business: Business, state?: { lastSentAt?: string; lastError?: string } | null) {
  return {
    whatsapp: business.whatsapp || '',
    whatsappVerifiedAt: business.whatsappVerifiedAt,
    ownerWhatsapp: business.ownerWhatsapp || '',
    ownerWhatsappVerifiedAt: business.ownerWhatsappVerifiedAt,
    ownerAlerts: business.ownerAlerts ?? { dailyReport: true, cancellations: true },
    lastReportAt: state?.lastSentAt,
    lastError: state?.lastError
  };
}

const failure = (error: unknown) =>
  error instanceof PhoneError ? { status: error.status, message: error.message } : null;

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(view(business, await reportState(business.id)));
  })
);

router.post(
  '/code',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const kind = kindOf(req.body?.kind);
    if (!kind) return res.status(400).json({ message: 'Escolha qual número confirmar.' });
    try {
      res.json(await requestPhoneCode(business, kind, req.body?.phone));
    } catch (error) {
      const known = failure(error);
      if (!known) throw error;
      res.status(known.status).json({ message: known.message });
    }
  })
);

router.post(
  '/confirm',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const kind = kindOf(req.body?.kind);
    if (!kind) return res.status(400).json({ message: 'Escolha qual número confirmar.' });
    try {
      const updated = await confirmPhoneCode(business, kind, req.body?.code);
      await recordActivity(
        req,
        'settings.business',
        `${kind === 'store' ? 'WhatsApp da loja' : 'WhatsApp do responsável'} confirmado: ${
          kind === 'store' ? updated.whatsapp : updated.ownerWhatsapp
        }`
      );
      res.json({ contacts: view(updated, await reportState(updated.id)), business: updated });
    } catch (error) {
      const known = failure(error);
      if (!known) throw error;
      res.status(known.status).json({ message: known.message });
    }
  })
);

router.put(
  '/alerts',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const current = business.ownerAlerts ?? { dailyReport: true, cancellations: true };
    const ownerAlerts = {
      dailyReport: typeof req.body?.dailyReport === 'boolean' ? req.body.dailyReport : current.dailyReport,
      cancellations: typeof req.body?.cancellations === 'boolean' ? req.body.cancellations : current.cancellations
    };
    const updated = await mutateCollection<Business, Business | null>('businesses', (items) => {
      const index = items.findIndex((item) => item.id === business.id);
      if (index < 0) return null;
      const next = [...items];
      next[index] = { ...items[index], ownerAlerts, updatedAt: new Date().toISOString() };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(view(updated, await reportState(updated.id)));
  })
);

/** Manda agora o resumo das últimas horas, para o responsável ver como chega. */
router.post(
  '/test-report',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!business.ownerWhatsapp) return res.status(409).json({ message: 'Confirme o WhatsApp do responsável antes.' });
    const now = new Date();
    try {
      const summary = await sendDailyReport(business, new Date(now.getTime() - 20 * 3600_000), now);
      res.json({ orders: summary.orders, revenue: summary.revenue });
    } catch (error) {
      res.status(502).json({ message: `Não foi possível enviar: ${(error as Error).message}` });
    }
  })
);

export default router;
