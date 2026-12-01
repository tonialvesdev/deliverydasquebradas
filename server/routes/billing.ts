import { Router } from 'express';
import type { User } from '../../src/types';
import { SOFTWARE_PLANS, type SoftwarePlanId } from '../../src/config/planos';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requirePermission, teamContext } from '../services/team';
import { getAccessSummary } from '../services/access';
import {
  couponFor,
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
  cancelPlanCard,
  cardOf,
  createPlanCard,
  planCardEnabled,
  publicCardSubscription,
  refreshPlanCard
} from '../services/planosCartao';
import { wrap } from '../utils/asyncHandler';
import { CouponError } from '../services/cuponsPlano';

/**
 * Pagamento dos planos na conta do Delivery das Quebradas no Mercado Pago: Pix mês a mês ("Pagar agora") ou cartão com
 * cobrança automática. Sem as chaves no servidor, as rotas avisam que a contratação é pela equipe.
 */
const router = Router();

const isSoftwarePlan = (planId: unknown): planId is SoftwarePlanId => SOFTWARE_PLANS.includes(planId as SoftwarePlanId);

/** Aviso de pagamento do Mercado Pago na conta do Delivery das Quebradas (Pix dos planos). */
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

router.get('/status', requireAuth, (_req, res) => res.json({ pix: planPixEnabled(), card: planCardEnabled() }));

/** Cartão de crédito com cobrança mensal automática: cria a assinatura e devolve a página do Mercado Pago. */
router.post(
  '/card',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!planCardEnabled())
      return res.status(409).json({ message: 'O pagamento no cartão ainda não está ligado. Fale com a nossa equipe.' });
    const planId = req.body?.planId;
    if (!isSoftwarePlan(planId)) return res.status(400).json({ message: 'Escolha um dos planos do sistema.' });
    const owner = await ownerOf(req);
    if (!owner) return res.status(401).json({ message: 'Sessão inválida.' });
    const email = typeof req.body?.payerEmail === 'string' ? req.body.payerEmail : owner.email;
    try {
      const card = await createPlanCard(owner, planId, email, req.body?.withPixel === true);
      res.status(201).json({ ...publicCardSubscription(card), initPoint: card.initPoint });
    } catch (error) {
      const message = pixFailure(error);
      if (message) return res.status(502).json({ message });
      throw error;
    }
  })
);

/** Na volta do Mercado Pago, a tela confere se o cartão foi aceito e a primeira cobrança caiu. */
router.get(
  '/card/:id',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!planCardEnabled()) return res.status(404).json({ message: 'Assinatura não encontrada.' });
    const owner = await ownerOf(req);
    const card = owner ? await cardOf(owner.id, String(req.params.id)) : undefined;
    if (!card) return res.status(404).json({ message: 'Assinatura não encontrada.' });
    try {
      res.json(publicCardSubscription(await refreshPlanCard(card)));
    } catch (error) {
      if (pixFailure(error)) return res.json(publicCardSubscription(card));
      throw error;
    }
  })
);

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
    if (!isSoftwarePlan(planId) && planId !== 'meta_pixel')
      return res.status(400).json({ message: 'Escolha um dos planos do sistema.' });
    const owner = await ownerOf(req);
    if (!owner) return res.status(401).json({ message: 'Sessão inválida.' });
    if (planId === 'meta_pixel') {
      // O Pixel avulso é adicional do Essencial: no CRM e no CRM AI ele já vem incluído.
      const access = await getAccessSummary(owner);
      if (access.plan !== 'essential' || access.planStatus !== 'active')
        return res.status(409).json({
          message:
            access.plan && access.planStatus !== 'none' && access.plan !== 'essential'
              ? 'O Pixel da Meta já vem incluído no seu plano.'
              : 'O Pixel da Meta é um adicional do plano Essencial. Pague o plano primeiro (dá para incluir o Pixel no mesmo Pix).'
        });
    }
    try {
      res
        .status(201)
        .json(
          publicPlanCharge(
            await createPlanPix(
              owner,
              planId,
              new Date(),
              req.body?.withPixel === true,
              typeof req.body?.couponCode === 'string' ? req.body.couponCode : ''
            )
          )
        );
    } catch (error) {
      if (error instanceof CouponError) return res.status(400).json({ message: error.message });
      const message = pixFailure(error);
      if (message) return res.status(502).json({ message });
      throw error;
    }
  })
);

/** Confere o cupom antes de gerar o Pix: a tela mostra o desconto. */
router.get(
  '/coupon',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const planId = req.query.planId;
    if (!isSoftwarePlan(planId) && planId !== 'meta_pixel')
      return res.status(400).json({ message: 'Escolha um dos planos do sistema.' });
    const owner = await ownerOf(req);
    if (!owner) return res.status(401).json({ message: 'Sessão inválida.' });
    try {
      const coupon = await couponFor(owner, planId, String(req.query.code ?? ''));
      res.json({ code: coupon.code, percentOff: coupon.percentOff });
    } catch (error) {
      if (error instanceof CouponError) return res.status(400).json({ message: error.message });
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
  '/cancel',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
    if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
    // Cartão no Mercado Pago (o plano é do dono, mesmo quando um gerente cancela).
    if (planCardEnabled()) {
      const owner = (await teamContext(user)).owner;
      try {
        const cancelled = await cancelPlanCard(owner.id);
        if (cancelled) return res.json(cancelled);
      } catch (error) {
        const message = pixFailure(error);
        if (message) return res.status(502).json({ message });
        throw error;
      }
    }
    res.status(409).json({ message: 'Não há cobrança automática ativa para cancelar.' });
  })
);

export default router;
