import { Router } from 'express';
import type { User } from '../../src/types';
import { findOne } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { verifyPassword } from '../auth/password';
import { AttemptLimiter, minutesText } from '../auth/attempts';
import {
  confirmSetup,
  confirmWhatsappSetup,
  disableTwoFactor,
  regenerateRecoveryCodes,
  removeTwoFactorMethod,
  sendWhatsappCode,
  startSetup,
  twoFactorStatus,
  verifySecondFactor,
  type CodeCheck
} from '../auth/twoFactor';
import { currentBusiness } from '../services/currentBusiness';
import { codeSender, NO_SENDER_MESSAGE, normalizePhone } from '../services/numerosConfirmados';
import { isDemoEmail } from '../services/demoAccount';
import { wrap } from '../utils/asyncHandler';
import { recordActivity } from '../services/activity';

/** Conta > Segurança: verificação em duas etapas da pessoa logada (dono ou funcionário). */
const router = Router();
router.use(requireAuth);

/** Senha conferida nestas telas: no máximo 8 erros a cada 15 minutos por conta. */
const passwordByUser = new AttemptLimiter(8, 15 * 60_000);
const tooMany = (ms: number) => ({ message: `Muitas tentativas. Aguarde ${minutesText(ms)} e tente de novo.` });
const DEMO_MESSAGE =
  'A conta de demonstração é compartilhada e não usa verificação em duas etapas. Ative na sua conta própria.';

async function me(req: AuthenticatedRequest) {
  return findOne<User>('users', req.userId!);
}

/** Confere a senha atual com limite de tentativas. Devolve a resposta de erro, ou null se conferiu. */
function checkPassword(user: User, password: unknown) {
  const blocked = passwordByUser.blockedFor(user.id);
  if (blocked) return { status: 429, body: tooMany(blocked) };
  if (!verifyPassword(String(password ?? ''), user.password)) {
    passwordByUser.record(user.id);
    return { status: 400, body: { message: 'A senha atual não confere.' } };
  }
  passwordByUser.reset(user.id);
  return null;
}

function codeError(check: Exclude<CodeCheck, { ok: true }>) {
  if (check.reason === 'blocked') return { status: 429, body: tooMany(check.retryAfterMs) };
  if (check.reason === 'not_enabled')
    return { status: 400, body: { message: 'A verificação em duas etapas não está ativa.' } };
  return {
    status: 400,
    body: {
      message: 'Código incorreto. Use o código do aplicativo, o que chegou no WhatsApp ou um código de recuperação.'
    }
  };
}

/** Quem manda o código desta pessoa: o WhatsApp do Delivery das Quebradas ou o da loja dela. */
async function senderForUser(user: User) {
  return codeSender((await currentBusiness(user.id))?.id);
}

router.get(
  '/two-factor',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    res.json({
      ...(await twoFactorStatus(user.id)),
      demo: isDemoEmail(user.email),
      recommended: user.role === 'admin'
    });
  })
);

/** Começa a ativação (pede a senha: uma sessão roubada não consegue trancar o dono fora da conta). */
router.post(
  '/two-factor/setup',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (isDemoEmail(user.email)) return res.status(400).json({ message: DEMO_MESSAGE });
    const failed = checkPassword(user, req.body?.password);
    if (failed) return res.status(failed.status).json(failed.body);
    const result = await startSetup(user.id, user.email);
    if ('error' in result) return res.status(409).json({ message: result.error });
    res.json(result);
  })
);

/** Confirma com o primeiro código e devolve os códigos de recuperação (uma vez só). */
router.post(
  '/two-factor/confirm',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (isDemoEmail(user.email)) return res.status(400).json({ message: DEMO_MESSAGE });
    const result = await confirmSetup(user.id, String(req.body?.code ?? ''));
    if ('error' in result) return res.status(400).json({ message: result.error });
    await recordActivity(req, 'security.2fa.enable');
    res.json({ recoveryCodes: result.recoveryCodes, message: 'Verificação em duas etapas ativada.' });
  })
);

/** Códigos de recuperação novos (os antigos deixam de valer). Exige um código válido. */
router.post(
  '/two-factor/recovery-codes',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    const check = await verifySecondFactor(user.id, String(req.body?.code ?? ''));
    if (!check.ok) {
      const failed = codeError(check);
      return res.status(failed.status).json(failed.body);
    }
    const recoveryCodes = await regenerateRecoveryCodes(user.id);
    if (!recoveryCodes) return res.status(400).json({ message: 'A verificação em duas etapas não está ativa.' });
    res.json({ recoveryCodes, message: 'Códigos novos gerados. Os anteriores não valem mais.' });
  })
);

/** Ligar o WhatsApp: confere a senha e manda um código para o número informado. */
router.post(
  '/two-factor/whatsapp/setup',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (isDemoEmail(user.email)) return res.status(400).json({ message: DEMO_MESSAGE });
    const failed = checkPassword(user, req.body?.password);
    if (failed) return res.status(failed.status).json(failed.body);
    const phone = normalizePhone(req.body?.phone);
    if (!phone) return res.status(400).json({ message: 'Informe um número de WhatsApp válido, com DDD.' });
    const send = await senderForUser(user);
    if (!send) return res.status(409).json({ message: NO_SENDER_MESSAGE });
    const result = await sendWhatsappCode(user.id, 'setup', send, phone);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    res.json({ phone: result.phone, expiresAt: result.expiresAt });
  })
);

/** Confirma o WhatsApp com o código recebido. Se for a primeira forma ligada, devolve os códigos de recuperação. */
router.post(
  '/two-factor/whatsapp/confirm',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    const result = await confirmWhatsappSetup(user.id, String(req.body?.code ?? ''));
    if ('error' in result) return res.status(400).json({ message: result.error });
    await recordActivity(req, 'security.2fa.enable');
    res.json({ recoveryCodes: result.recoveryCodes, message: 'Código pelo WhatsApp ativado.' });
  })
);

/** Manda um código no WhatsApp já confirmado (para gerar códigos novos ou desativar). */
router.post(
  '/two-factor/whatsapp/send-code',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    const send = await senderForUser(user);
    if (!send) return res.status(409).json({ message: NO_SENDER_MESSAGE });
    const result = await sendWhatsappCode(user.id, 'login', send);
    if (!result.ok) return res.status(result.status).json({ message: result.message });
    res.json({ phone: result.phone, expiresAt: result.expiresAt });
  })
);

/** Desliga a 2FA: senha e código (do aplicativo ou de recuperação). */
router.post(
  '/two-factor/disable',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await me(req);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    const failed = checkPassword(user, req.body?.password);
    if (failed) return res.status(failed.status).json(failed.body);
    const check = await verifySecondFactor(user.id, String(req.body?.code ?? ''));
    if (!check.ok) {
      const error = codeError(check);
      return res.status(error.status).json(error.body);
    }
    // "totp" ou "whatsapp" tira só aquela forma; sem método, desliga tudo.
    const method = req.body?.method;
    if (method === 'totp' || method === 'whatsapp') {
      await removeTwoFactorMethod(user.id, method);
      await recordActivity(req, 'security.2fa.disable');
      const status = await twoFactorStatus(user.id);
      return res.json({
        message: status.enabled
          ? `${method === 'totp' ? 'Aplicativo autenticador' : 'Código pelo WhatsApp'} removido.`
          : 'Verificação em duas etapas desativada.'
      });
    }
    await disableTwoFactor(user.id);
    await recordActivity(req, 'security.2fa.disable');
    res.json({ message: 'Verificação em duas etapas desativada.' });
  })
);

export default router;
