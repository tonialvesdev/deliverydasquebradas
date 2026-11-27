import { Router } from 'express';
import type { User } from '../../src/types';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requirePermission, teamContext } from '../services/team';
import {
  createPlanPix,
  handlePlanWebhook,
  planChargeOf,
  planPixEnabled,
  PlanPixError,
  publicPlanCharge,
  refreshPlanPix
} from '../services/planosPix';
import { GatewayError } from '../services/payments/mercadoPago';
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

/** Aviso de pagamento do Mercado Pago na conta do MaisPedidos (Pix dos planos). */
router.post(
  '/mercadopago/webhook',
  wrap(async (req, res) => {
    res.sendStatus(
      await handlePlanWebhook({
        query: req.query as Record<string, unknown>,
        body: req.body,
        signature: req.header('x-signature') ?? undefined,
        requestId: req.header('x-request-id') ?? undefined
      })
    );
  })
);

router.get('/status', requireAuth, (_req, res) => res.json({ automatic: billingEnabled(), pix: planPixEnabled() }));

/** Dono do estabelecimento (o plano é dele, mesmo quando um gerente paga). */
async function ownerOf(req: AuthenticatedRequest) {
  const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
  return user ? (await teamContext(user)).owner : undefined;
}

const pixFailure = (error: unknown) =>
  error instanceof PlanPixError || error instanceof GatewayError ? error.message : null;

/** "Pagar agora": gera o Pix do plano (QR Code e copia e cola). */
router.post(
  '/pix',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!planPixEnabled())
      return res.status(409).json({ message: 'O pagamento por Pix ainda não está ligado. Fale com a nossa equipe.' });
    const planId = req.body?.planId;
    if (!isSoftwarePlan(planId)) return res.status(400).json({ message: 'Escolha um dos planos do sistema.' });
    const owner = await ownerOf(req);
    if (!owner) return res.status(401).json({ message: 'Sessão inválida.' });
    try {
      res.status(201).json(publicPlanCharge(await createPlanPix(owner, planId)));
    } catch (error) {
      const message = pixFailure(error);
      if (message) return res.status(502).json({ message });
      throw error;
    }
  })
);

/** A tela pergunta de tempos em tempos se o Pix já foi pago. */
router.get(
  '/pix/:id',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!planPixEnabled()) return res.status(404).json({ message: 'Pix não encontrado.' });
    const owner = await ownerOf(req);
    const charge = owner ? await planChargeOf(owner.id, String(req.params.id)) : undefined;
    if (!charge) return res.status(404).json({ message: 'Pix não encontrado.' });
    try {
      res.json(publicPlanCharge(await refreshPlanPix(charge)));
    } catch (error) {
      // Mercado Pago sem responder agora: a tela continua esperando com a situação que já tem.
      if (pixFailure(error)) return res.json(publicPlanCharge(charge));
      throw error;
    }
  })
);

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
