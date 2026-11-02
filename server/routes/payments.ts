import { Router } from 'express';
import type { Request } from 'express';
import { AttemptLimiter } from '../auth/attempts';
import { publicOrigin } from '../auth/passwordReset';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import {
  cancelPointCharge,
  effectiveStatus,
  handleAsaasWebhook,
  handleMercadoPagoWebhook,
  pointChargeStatus,
  refundOrderPayment,
  startPointCharge,
  type OnlineCharge
} from '../services/payments/charges';
import { asaasTestConnection, type AsaasEnvironment } from '../services/payments/asaas';
import { GatewayError, mpListTerminals, mpSetPdvMode, mpTestConnection } from '../services/payments/mercadoPago';
import {
  activePixProvider,
  ensureWebhookKey,
  gatewaySettingsFor,
  pointReady,
  publicGatewaySettings,
  saveGatewaySettings
} from '../services/payments/settings';
import { recordActivity } from '../services/activity';
import { brl } from '../../src/utils/atividades';

/**
 * Pagamentos online da loja: configuração dos gateways (Mercado Pago e Asaas), webhooks,
 * maquininha (Mercado Pago Point) e estorno. O Pix do cardápio fica em routes/storefront.ts.
 */
const router = Router();

// Webhooks não têm sessão: quem valida é a assinatura (Mercado Pago) ou o token (Asaas).
const webhookLimiter = new AttemptLimiter(240, 60_000);
const webhookRequest = (req: Request) => ({
  query: req.query as Record<string, unknown>,
  headers: req.headers,
  body: req.body
});

router.post(
  '/webhooks/mercadopago/:key',
  wrap(async (req, res) => {
    if (webhookLimiter.blockedFor(`mp:${req.ip}`)) return res.sendStatus(429);
    webhookLimiter.record(`mp:${req.ip}`);
    res.sendStatus(await handleMercadoPagoWebhook(String(req.params.key), webhookRequest(req)));
  })
);

router.post(
  '/webhooks/asaas/:key',
  wrap(async (req, res) => {
    if (webhookLimiter.blockedFor(`asaas:${req.ip}`)) return res.sendStatus(429);
    webhookLimiter.record(`asaas:${req.ip}`);
    res.sendStatus(await handleAsaasWebhook(String(req.params.key), webhookRequest(req)));
  })
);

router.use(requireAuth);

/** Cobrança como o painel vê (sem código Pix nem documento do pagador). */
const chargeView = (charge: OnlineCharge) => ({
  id: charge.id,
  provider: charge.provider,
  kind: charge.kind,
  status: effectiveStatus(charge),
  amount: charge.amountCents / 100,
  method: charge.method,
  expiresAt: charge.expiresAt,
  paidAt: charge.paidAt,
  refundedAt: charge.refundedAt,
  message: charge.message,
  providerStatus: charge.providerStatus
});

const gatewayMessage = (error: unknown) =>
  error instanceof GatewayError ? error.message : 'Não foi possível falar com o provedor de pagamento.';

router.get(
  '/settings',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(publicGatewaySettings(await ensureWebhookKey(business.id), publicOrigin(req)));
  })
);

router.put(
  '/settings',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const saved = await saveGatewaySettings(business.id, req.body);
    if ('error' in saved) return res.status(400).json({ message: saved.error });
    await recordActivity(
      req,
      'payment.gateway',
      `Pix automático: ${saved.value.pixProvider === 'none' ? 'desligado' : saved.value.pixProvider === 'mercadopago' ? 'Mercado Pago' : 'Asaas'}`
    );
    res.json(publicGatewaySettings(saved.value, publicOrigin(req)));
  })
);

/** O que o PDV precisa saber: se há maquininha e Pix automático (sem credenciais). */
router.get(
  '/status',
  requirePermission('orders', 'settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const settings = await gatewaySettingsFor(business.id);
    res.json({
      pixProvider: activePixProvider(settings),
      pointReady: pointReady(settings),
      terminalName: settings.mercadoPago.terminalName || settings.mercadoPago.terminalId || undefined
    });
  })
);

const testLimiter = new AttemptLimiter(10, 60_000);

/** "Testar conexão": chamada barata no provedor, com a credencial digitada (ou a já salva). */
router.post(
  '/settings/test',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (testLimiter.blockedFor(business.id))
      return res.status(429).json({ message: 'Muitos testes seguidos. Aguarde um minuto.' });
    testLimiter.record(business.id);
    const saved = await gatewaySettingsFor(business.id);
    const typed = typeof req.body?.credential === 'string' ? req.body.credential.trim().slice(0, 400) : '';
    try {
      if (req.body?.provider === 'mercadopago') {
        const token = typed || saved.mercadoPago.accessToken;
        if (!token) return res.status(400).json({ message: 'Informe o access token do Mercado Pago.' });
        const { account } = await mpTestConnection(token);
        return res.json({ ok: true, message: `Conectado à conta ${account || 'do Mercado Pago'}.` });
      }
      if (req.body?.provider === 'asaas') {
        const apiKey = typed || saved.asaas.apiKey;
        const environment: AsaasEnvironment =
          req.body?.environment === 'producao'
            ? 'producao'
            : req.body?.environment === 'sandbox'
              ? 'sandbox'
              : saved.asaas.environment;
        if (!apiKey) return res.status(400).json({ message: 'Informe a chave de API do Asaas.' });
        await asaasTestConnection({ apiKey, environment });
        return res.json({
          ok: true,
          message: `Conectado ao Asaas (${environment === 'producao' ? 'produção' : 'sandbox'}).`
        });
      }
      res.status(400).json({ message: 'Escolha o provedor para testar.' });
    } catch (error) {
      res.status(400).json({ message: gatewayMessage(error) });
    }
  })
);

/** Maquininhas (Point) da conta do Mercado Pago da loja. */
router.get(
  '/point/terminals',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const settings = await gatewaySettingsFor(business.id);
    if (!settings.mercadoPago.accessToken)
      return res.status(400).json({ message: 'Conecte a conta do Mercado Pago primeiro.' });
    try {
      const terminals = await mpListTerminals(settings.mercadoPago.accessToken);
      res.json(
        terminals.map((terminal) => ({
          id: terminal.id,
          operatingMode: terminal.operating_mode ?? '',
          posId: terminal.pos_id,
          storeId: terminal.store_id
        }))
      );
    } catch (error) {
      res.status(502).json({ message: gatewayMessage(error) });
    }
  })
);

router.post(
  '/point/terminals/:id/pdv-mode',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const settings = await gatewaySettingsFor(business.id);
    if (!settings.mercadoPago.accessToken)
      return res.status(400).json({ message: 'Conecte a conta do Mercado Pago primeiro.' });
    try {
      const terminal = await mpSetPdvMode(settings.mercadoPago.accessToken, String(req.params.id));
      res.json({ id: terminal?.id ?? String(req.params.id), operatingMode: terminal?.operating_mode ?? 'PDV' });
    } catch (error) {
      res.status(502).json({ message: gatewayMessage(error) });
    }
  })
);

/** Cobrar na maquininha: o valor é o total do pedido gravado no servidor. */
router.post(
  '/orders/:orderId/point',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const method = req.body?.method === 'debit_card' ? 'debit_card' : 'credit_card';
    const result = await startPointCharge(business.id, String(req.params.orderId), method);
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    await recordActivity(
      req,
      'payment.point',
      `${method === 'debit_card' ? 'Débito' : 'Crédito'} · ${brl(result.charge.amountCents / 100)}`
    );
    res.status(201).json(chargeView(result.charge));
  })
);

router.get(
  '/orders/:orderId/point',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const charge = await pointChargeStatus(business.id, String(req.params.orderId));
    if (!charge) return res.status(404).json({ message: 'Nenhuma cobrança na maquininha para este pedido.' });
    res.json(chargeView(charge));
  })
);

router.post(
  '/orders/:orderId/point/cancel',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const result = await cancelPointCharge(business.id, String(req.params.orderId));
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    res.json(chargeView(result.charge));
  })
);

/** Estorna o pagamento online (Pix automático ou maquininha) de um pedido cancelado. */
router.post(
  '/orders/:orderId/refund',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const result = await refundOrderPayment(business.id, String(req.params.orderId));
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    await recordActivity(req, 'payment.refund', brl(result.charge.amountCents / 100));
    res.json(chargeView(result.charge));
  })
);

export default router;
