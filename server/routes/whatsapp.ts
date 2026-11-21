import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { User, WhatsAppMessage } from '../../src/types';
import { findOne, mutateCollection, readCollectionBy } from '../database/repository';
import { publishLiveEvent } from '../services/liveEvents';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import {
  completeEmbeddedSignup,
  getEmbeddedSignupConfig,
  getWhatsAppStatus,
  sendWhatsAppText
} from '../services/whatsapp';
import { desconectarWeb, iniciarConexaoWeb } from '../services/whatsappWeb';
import { AttemptLimiter } from '../auth/attempts';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';
import { recordActivity } from '../services/activity';

const router = Router();
/** Gerar QR Code ou código é barato para nós e caro para o WhatsApp: limite por loja e por IP. */
const inicioPorLoja = new AttemptLimiter(12, 15 * 60_000);
const inicioPorIp = new AttemptLimiter(30, 15 * 60_000);
const digits = (value: unknown) => (typeof value === 'string' ? value.replace(/\D/g, '') : '');

async function businessIdFor(req: AuthenticatedRequest) {
  return (req.userId ? await findOne<User>('users', req.userId) : undefined)?.businessId || '';
}

router.get(
  '/status',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    res.json(await getWhatsAppStatus(await businessIdFor(req)));
  })
);

router.get('/embedded-signup/config', requireAuth, (_req, res) => res.json(getEmbeddedSignupConfig()));

router.post(
  '/embedded-signup/complete',
  requireAuth,
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const phoneNumberId = digits(req.body?.phoneNumberId);
    const businessAccountId = digits(req.body?.businessAccountId);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (!code || !phoneNumberId || !businessAccountId)
      return res.status(400).json({ message: 'A Meta não devolveu todos os dados da conexão.' });
    try {
      await completeEmbeddedSignup({ businessId, code, phoneNumberId, businessAccountId });
      const status = await getWhatsAppStatus(businessId);
      await recordActivity(req, 'settings.whatsapp', status.displayPhoneNumber ?? '');
      res.json(status);
    } catch (error) {
      res
        .status(502)
        .json({ message: error instanceof Error ? error.message : 'Não foi possível concluir a conexão com a Meta.' });
    }
  })
);

/**
 * Conexão pelo jeito do WhatsApp Web: QR Code (`metodo: 'qr'`) ou código para digitar no celular
 * (`metodo: 'numero'`, com o número da loja). A tela acompanha pelo /status (e pelos avisos ao vivo).
 */
router.post(
  '/web/start',
  requireAuth,
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    const metodo = req.body?.metodo === 'numero' ? 'numero' : 'qr';
    const ip = req.ip ?? '';
    const bloqueado = inicioPorLoja.blockedFor(businessId) || inicioPorIp.blockedFor(ip);
    if (bloqueado) return res.status(429).json({ message: 'Muitas tentativas de conexão. Aguarde alguns minutos.' });
    inicioPorLoja.record(businessId);
    inicioPorIp.record(ip);
    try {
      await iniciarConexaoWeb(businessId, metodo, typeof req.body?.telefone === 'string' ? req.body.telefone : '');
    } catch (error) {
      return res.status(400).json({ message: error instanceof Error ? error.message : 'Não foi possível iniciar.' });
    }
    await recordActivity(
      req,
      'settings.whatsapp',
      metodo === 'numero' ? 'WhatsApp Web (número)' : 'WhatsApp Web (QR Code)'
    );
    res.json(await getWhatsAppStatus(businessId));
  })
);

/** Desconecta o WhatsApp Web: sai do "aparelho conectado" no celular e apaga a sessão guardada. */
router.post(
  '/web/disconnect',
  requireAuth,
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    await desconectarWeb(businessId);
    await recordActivity(req, 'settings.whatsapp', 'WhatsApp Web desconectado');
    res.json(await getWhatsAppStatus(businessId));
  })
);

router.get(
  '/messages',
  requireAuth,
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const businessId = await businessIdFor(req);
    const messages = await readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', businessId);
    res.json(messages.slice(-100));
  })
);

router.post(
  '/messages',
  requireAuth,
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const to = digits(req.body?.to);
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const businessId = await businessIdFor(req);
    if (!businessId) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (to.length < 8 || to.length > 15)
      return res.status(400).json({ message: 'Informe o número com DDI e DDD, apenas com dígitos.' });
    if (!text || text.length > 4096)
      return res.status(400).json({ message: 'A mensagem deve ter entre 1 e 4096 caracteres.' });

    try {
      const providerId = await sendWhatsAppText(businessId, to, text);
      const message: WhatsAppMessage = {
        id: randomUUID(),
        businessId,
        providerId,
        direction: 'outgoing',
        from: 'business',
        to,
        text,
        status: 'sent',
        createdAt: new Date().toISOString()
      };
      await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
        items: [...items, message],
        result: true
      }));
      publishLiveEvent(businessId, 'whatsapp');
      res.status(201).json(message);
    } catch (error) {
      res
        .status(502)
        .json({ message: error instanceof Error ? error.message : 'Não foi possível enviar pela WhatsApp Cloud API.' });
    }
  })
);

export default router;
