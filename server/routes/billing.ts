import { Router } from 'express';
import type { User } from '../../src/types';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requirePermission } from '../services/team';
import {
  BillingError,
  billingEnabled,
  cancelRenewal,
  cleanDocument,
  handleWebhook,
  isSoftwarePlan,
  startCheckout,
  validWebhookToken
} from '../services/billing';
import { wrap } from '../utils/asyncHandler';

/** Cobrança automática dos planos (Asaas). Sem ASAAS_API_KEY, as rotas avisam que a cobrança é manual. */
const router = Router();

/** Aviso de pagamento do Asaas (sem sessão: confere o token do webhook). */
router.post(
  '/asaas/webhook',
  wrap(async (req, res) => {
    if (!validWebhookToken(req.header('asaas-access-token')))
      return res.status(401).json({ message: 'Token inválido.' });
    const result = await handleWebhook(req.body ?? {});
    // Responde 200 mesmo para avisos que não interessam: senão o Asaas tenta de novo e pausa a fila.
    res.json({ received: true, ...result });
  })
);

router.get('/status', requireAuth, (_req, res) => res.json({ automatic: billingEnabled() }));

router.post(
  '/checkout',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!billingEnabled())
      return res.status(409).json({
        message: 'A cobrança automática não está configurada. Use "Quero este plano" para falar com a equipe.'
      });
    const planId = req.body?.planId;
    if (!isSoftwarePlan(planId)) return res.status(400).json({ message: 'Escolha um dos planos do sistema.' });
    const document = cleanDocument(req.body?.document);
    if (!document)
      return res.status(400).json({ message: 'Informe um CPF ou CNPJ válido. Ele é exigido para emitir a cobrança.' });
    const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
    if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
    try {
      res.status(201).json(await startCheckout(user, planId, document));
    } catch (error) {
      if (error instanceof BillingError) return res.status(502).json({ message: error.message });
      throw error;
    }
  })
);

router.post(
  '/cancel',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!billingEnabled()) return res.status(409).json({ message: 'A cobrança automática não está configurada.' });
    const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
    if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
    try {
      res.json(await cancelRenewal(user));
    } catch (error) {
      if (error instanceof BillingError) return res.status(409).json({ message: error.message });
      throw error;
    }
  })
);

export default router;
