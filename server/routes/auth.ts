import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Business, User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/repository';
import { createSession } from '../auth/session';
import { hashPassword, passwordNeedsUpgrade, verifyPassword } from '../auth/password';
import { AttemptLimiter, minutesText } from '../auth/attempts';
import {
  createPasswordReset,
  MIN_PASSWORD_LENGTH,
  redeemPasswordReset,
  resetLink,
  setPassword
} from '../auth/passwordReset';
import { emailPending, redeemEmailConfirmation, sendConfirmationEmail } from '../auth/emailConfirmation';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { emailConfigured, passwordResetEmail, sendEmail } from '../services/email';
import { demoLoginBlocked, isDemoEmail } from '../services/demoAccount';
import { createChallenge, redeemChallenge, twoFactorEnabled } from '../auth/twoFactor';
import { findOne } from '../database/repository';
import { wrap } from '../utils/asyncHandler';

const router = Router();
const now = () => new Date().toISOString();
const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const publicUser = (user: User) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  businessId: user.businessId,
  createdAt: user.createdAt,
  role: user.role,
  avatarUrl: user.avatarUrl
});

/** Login: no máximo 8 senhas erradas por e-mail e 30 tentativas por IP a cada 15 minutos. */
const loginByEmail = new AttemptLimiter(8, 15 * 60_000);
const loginByIp = new AttemptLimiter(30, 15 * 60_000);
const registerByIp = new AttemptLimiter(10, 60 * 60_000);
/** Confirmação de e-mail: 5 reenvios por hora por conta e 30 códigos errados por IP a cada 15 minutos. */
const resendByUser = new AttemptLimiter(5, 60 * 60_000);
const confirmByIp = new AttemptLimiter(30, 15 * 60_000);
const forgotByIp = new AttemptLimiter(5, 15 * 60_000);
const forgotByEmail = new AttemptLimiter(3, 60 * 60_000);
const tooMany = (ms: number) => ({ message: `Muitas tentativas. Aguarde ${minutesText(ms)} e tente de novo.` });
/** Segunda etapa do login: além dos limites por desafio e por conta (server/auth/twoFactor.ts), um por IP. */
const twoFactorByIp = new AttemptLimiter(30, 15 * 60_000);

router.post(
  '/register',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    const blocked = registerByIp.blockedFor(ipKey);
    if (blocked) return res.status(429).json(tooMany(blocked));
    registerByIp.record(ipKey);
    const { name, email, password, businessName } = req.body ?? {};
    const normalizedEmail = clean(email).toLowerCase();

    if (
      ![name, normalizedEmail, password, businessName].every(clean) ||
      !normalizedEmail.includes('@') ||
      String(password).length < MIN_PASSWORD_LENGTH
    ) {
      return res.status(400).json({
        message: `Preencha nome, email válido, senha de ${MIN_PASSWORD_LENGTH} caracteres e estabelecimento.`
      });
    }

    const businessId = randomUUID();
    const user: User = {
      id: randomUUID(),
      name: clean(name),
      email: normalizedEmail,
      password: hashPassword(String(password)),
      businessId,
      createdAt: now(),
      // Só com e-mail configurado: sem ele ninguém conseguiria confirmar, e a loja ficaria travada para sempre.
      ...(emailConfigured() ? { emailPendingSince: now() } : {})
    };
    const business: Business = {
      id: businessId,
      userId: user.id,
      name: clean(businessName),
      segment: '',
      city: '',
      state: '',
      description: '',
      averageTicket: 0,
      monthlyRevenue: 0,
      monthlyOrders: 0,
      monthlyAdsInvestment: 0,
      mainSalesChannel: '',
      secondarySalesChannels: [],
      instagram: '',
      whatsapp: '',
      website: '',
      goal: '',
      createdAt: now(),
      updatedAt: now()
    };

    // A checagem de email duplicado faz parte da seção crítica: dois cadastros
    // simultâneos com o mesmo email não podem passar os dois pela verificação.
    const created = await mutateCollection<User, boolean>('users', (users) => {
      if (users.some((item) => item.email === normalizedEmail)) return null;
      return { items: [...users, user], result: true };
    });

    if (!created) return res.status(409).json({ message: 'Este email já está em uso.' });

    await mutateCollection<Business, true>('businesses', (businesses) => ({
      items: [...businesses, business],
      result: true
    }));

    // Sem esperar: e-mail lento ou fora do ar não atrasa nem impede o cadastro. O painel oferece o reenvio.
    if (user.emailPendingSince)
      void sendConfirmationEmail(req, user).catch((error) =>
        console.warn('[maispedido] e-mail de confirmação não enviado:', (error as Error).message)
      );

    res.status(201).json({ user: publicUser(user), business, token: createSession(user.id) });
  })
);

router.post(
  '/login',
  wrap(async (req, res) => {
    const email = clean(req.body?.email).toLowerCase();
    const password = req.body?.password;
    const emailKey = email;
    const ipKey = req.ip ?? '';
    const blocked = Math.max(loginByEmail.blockedFor(emailKey), loginByIp.blockedFor(ipKey));
    if (blocked) return res.status(429).json(tooMany(blocked));
    const user = (await readCollection<User>('users')).find((item) => item.email === email);
    if (!user || !verifyPassword(String(password ?? ''), user.password)) {
      loginByEmail.record(emailKey);
      loginByIp.record(ipKey);
      return res.status(401).json({ message: 'Email ou senha inválidos.' });
    }
    if (demoLoginBlocked(email, req.socket.remoteAddress)) {
      return res.status(403).json({
        message: 'A conta de demonstração só pode ser usada no computador onde o MaisPedidos está instalado.'
      });
    }
    loginByEmail.reset(emailKey);
    if (passwordNeedsUpgrade(user.password)) {
      await mutateCollection<User, undefined>('users', (users) => ({
        items: users.map((item) =>
          item.id === user.id ? { ...item, password: hashPassword(String(password)) } : item
        ),
        result: undefined
      }));
    }
    // Com a verificação em duas etapas, a senha certa só abre o desafio: a sessão sai depois do código.
    // A conta de demonstração (senha pública, compartilhada) nunca pede código.
    if (!isDemoEmail(user.email) && (await twoFactorEnabled(user.id))) {
      const challenge = await createChallenge(user.id);
      return res.json({ twoFactorRequired: true, challenge: challenge.token, expiresAt: challenge.expiresAt });
    }
    res.json({ user: publicUser(user), token: createSession(user.id) });
  })
);

/** Segunda etapa: troca o desafio + código do aplicativo (ou de recuperação) pela sessão. */
router.post(
  '/login/two-factor',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    const blocked = twoFactorByIp.blockedFor(ipKey);
    if (blocked) return res.status(429).json(tooMany(blocked));
    const result = await redeemChallenge(clean(req.body?.challenge), String(req.body?.code ?? ''));
    if (!result.ok) {
      twoFactorByIp.record(ipKey);
      return res.status(result.status).json({ message: result.message, restart: result.restart ?? false });
    }
    const user = await findOne<User>('users', result.userId);
    if (!user) return res.status(401).json({ message: 'Conta não encontrada.', restart: true });
    res.json({
      user: publicUser(user),
      token: createSession(user.id),
      method: result.method,
      recoveryRemaining: result.recoveryRemaining
    });
  })
);

/**
 * "Esqueci minha senha". A resposta é sempre a mesma, exista ou não a conta, para
 * ninguém descobrir quais e-mails estão cadastrados. Sem e-mail configurado no
 * servidor, avisa que a redefinição é feita pelo suporte.
 */
router.post(
  '/password/forgot',
  wrap(async (req, res) => {
    const email = clean(req.body?.email).toLowerCase();
    const ipKey = req.ip ?? '';
    const blocked = Math.max(forgotByIp.blockedFor(ipKey), forgotByEmail.blockedFor(email));
    if (blocked) return res.status(429).json(tooMany(blocked));
    forgotByIp.record(ipKey);
    if (!email.includes('@')) return res.status(400).json({ message: 'Informe o e-mail da sua conta.' });
    forgotByEmail.record(email);
    if (!emailConfigured()) {
      return res.json({
        emailSent: false,
        message: 'O envio automático de e-mail não está ativo. Fale com o suporte para receber um link de redefinição.'
      });
    }
    const user = (await readCollection<User>('users')).find((item) => item.email === email);
    if (user) {
      const token = await createPasswordReset(user.id);
      try {
        await sendEmail({ to: user.email, ...passwordResetEmail(user.name, resetLink(req, token)) });
      } catch (error) {
        console.warn('[maispedido] não foi possível enviar o e-mail de redefinição:', (error as Error).message);
      }
    }
    res.json({
      emailSent: true,
      message: 'Se este e-mail estiver cadastrado, enviamos um link para criar uma senha nova. Ele vale por 1 hora.'
    });
  })
);

/** Cria a senha nova a partir do link recebido. */
router.post(
  '/password/reset',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    const blocked = forgotByIp.blockedFor(`reset:${ipKey}`);
    if (blocked) return res.status(429).json(tooMany(blocked));
    const result = await redeemPasswordReset(clean(req.body?.token), String(req.body?.password ?? ''));
    if ('error' in result) {
      forgotByIp.record(`reset:${ipKey}`);
      return res.status(400).json({ message: result.error });
    }
    // Quem errou a senha várias vezes e redefiniu pelo link já pode entrar com a nova.
    loginByEmail.reset(result.user.email);
    res.json({ message: 'Senha alterada. Entre com a senha nova.' });
  })
);

/** Confirma o e-mail pelo código do link. */
router.post(
  '/email/confirm',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    const blocked = confirmByIp.blockedFor(ipKey);
    if (blocked) return res.status(429).json(tooMany(blocked));
    const user = await redeemEmailConfirmation(clean(req.body?.token));
    if (!user) {
      confirmByIp.record(ipKey);
      return res.status(400).json({ message: 'Este link é inválido, já foi usado ou venceu. Peça outro no painel.' });
    }
    res.json({ message: 'E-mail confirmado. Seu cardápio já pode receber pedidos.' });
  })
);

/** Envia outro link de confirmação (o anterior deixa de valer). */
router.post(
  '/email/resend',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = (await readCollection<User>('users')).find((item) => item.id === req.userId);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    if (!emailPending(user)) return res.status(409).json({ message: 'Este e-mail já está confirmado.' });
    const blocked = resendByUser.blockedFor(user.id);
    if (blocked) return res.status(429).json(tooMany(blocked));
    resendByUser.record(user.id);
    try {
      await sendConfirmationEmail(req, user);
    } catch (error) {
      console.warn('[maispedido] e-mail de confirmação não enviado:', (error as Error).message);
      return res.status(500).json({ message: 'Não foi possível enviar o e-mail agora. Tente de novo em instantes.' });
    }
    res.json({ message: 'Enviamos um link novo.' });
  })
);

/** Troca de senha de quem está logado; devolve uma sessão nova (as antigas deixam de valer). */
router.post(
  '/password/change',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = (await readCollection<User>('users')).find((item) => item.id === req.userId);
    if (!user) return res.status(404).json({ message: 'Conta não encontrada.' });
    const blocked = loginByEmail.blockedFor(user.email);
    if (blocked) return res.status(429).json(tooMany(blocked));
    if (!verifyPassword(String(req.body?.currentPassword ?? ''), user.password)) {
      loginByEmail.record(user.email);
      return res.status(400).json({ message: 'A senha atual não confere.' });
    }
    const next = String(req.body?.newPassword ?? '');
    if (next.length < MIN_PASSWORD_LENGTH)
      return res
        .status(400)
        .json({ message: `A senha nova precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.` });
    await setPassword(user.id, next);
    res.json({ message: 'Senha alterada. As outras sessões abertas foram encerradas.', token: createSession(user.id) });
  })
);

export default router;
