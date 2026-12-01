import { Router } from 'express';
import type { User } from '../../src/types';
import { mutateCollection, readCollection } from '../database/repository';
import { createSession } from '../auth/session';
import { hashPassword, passwordNeedsUpgrade, verifyPassword } from '../auth/password';
import { googleClientId, verificarTokenGoogle } from '../auth/google';
import { cadastroAberto, criarConta } from '../services/novaConta';
import { getAccessSummary } from '../services/access';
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
import {
  challengeUser,
  createChallenge,
  redeemChallenge,
  sendWhatsappCode,
  twoFactorEnabled,
  twoFactorMethods,
  twoFactorRecord
} from '../auth/twoFactor';
import { currentBusiness } from '../services/currentBusiness';
import { codeSender, NO_SENDER_MESSAGE } from '../services/numerosConfirmados';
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
  avatarUrl: user.avatarUrl,
  senhaProvisoria: user.senhaProvisoria,
  staffRole: user.staffRole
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

/** Manda o código do login no WhatsApp confirmado da conta. */
async function sendLoginCode(userId: string) {
  const send = await codeSender((await currentBusiness(userId))?.id);
  if (!send) return { ok: false as const, status: 409, message: NO_SENDER_MESSAGE };
  return sendWhatsappCode(userId, 'login', send);
}

/**
 * Senha (ou Google) certa com 2FA ligada: abre o desafio e diz quais formas a conta tem. Só com o WhatsApp
 * (sem aplicativo), o código já sai na hora; com os dois, a pessoa escolhe na tela.
 */
async function twoFactorChallengeResponse(userId: string) {
  const challenge = await createChallenge(userId);
  const methods = twoFactorMethods(await twoFactorRecord(userId));
  let whatsappSent: string | undefined;
  let whatsappError: string | undefined;
  if (methods.whatsapp && !methods.totp) {
    const sent = await sendLoginCode(userId);
    if (sent.ok) whatsappSent = sent.phone;
    else whatsappError = sent.message;
  }
  return {
    twoFactorRequired: true,
    challenge: challenge.token,
    expiresAt: challenge.expiresAt,
    methods,
    whatsappSent,
    whatsappError
  };
}
const googleByIp = new AttemptLimiter(30, 15 * 60_000);
const CADASTRO_FECHADO =
  'As contas são criadas pelo nosso consultor. Fale com ele pelo WhatsApp para receber seu acesso.';

/** O que a tela de login precisa saber: se mostra "Criar conta" e se oferece o login com o Google. */
router.get('/options', (_req, res) => {
  res.json({ cadastroAberto: cadastroAberto(), googleClientId: googleClientId() || null });
});

router.post(
  '/register',
  wrap(async (req, res) => {
    if (!cadastroAberto()) return res.status(403).json({ message: CADASTRO_FECHADO });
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

    const criada = await criarConta({
      name: clean(name),
      email: normalizedEmail,
      password: String(password),
      businessName: clean(businessName),
      // Só com e-mail configurado: sem ele ninguém conseguiria confirmar, e a loja ficaria travada para sempre.
      ...(emailConfigured() ? { emailPendingSince: now() } : {})
    });
    if (!criada) return res.status(409).json({ message: 'Este email já está em uso.' });
    const { user, business } = criada;

    // Sem esperar: e-mail lento ou fora do ar não atrasa nem impede o cadastro. O painel oferece o reenvio.
    if (user.emailPendingSince)
      void sendConfirmationEmail(req, user).catch((error) =>
        console.warn('[deliverydq] e-mail de confirmação não enviado:', (error as Error).message)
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
        message: 'A conta de demonstração só pode ser usada no computador onde o Delivery das Quebradas está instalado.'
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
    if (!isDemoEmail(user.email) && (await twoFactorEnabled(user.id)))
      return res.json(await twoFactorChallengeResponse(user.id));
    res.json({ user: publicUser(user), token: createSession(user.id) });
  })
);

/** Plano do sistema ativo e dentro da validade (o funcionário usa o plano do dono; o administrador sempre está em dia). */
async function assinaturaEmDia(user: User) {
  // Funcionário da equipe Delivery das Quebradas não tem loja nem plano: entra pelo Google como pela senha.
  if (user.staffRole) return true;
  return (await getAccessSummary(user)).planStatus === 'active';
}

/**
 * Login com o Google. Só entra quem já tem conta com o mesmo e-mail (criada pelo consultor):
 * o Google prova o e-mail, não cria conta. Com a verificação em duas etapas ligada, pede o código igual à senha.
 */
router.post(
  '/google',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    const blocked = googleByIp.blockedFor(ipKey);
    if (blocked) return res.status(429).json(tooMany(blocked));
    const identidade = await verificarTokenGoogle(clean(req.body?.credential)).catch((error) => {
      console.warn('[deliverydq] login com o Google:', (error as Error).message);
      return { erro: 'Não foi possível falar com o Google agora. Tente de novo ou entre com a senha.' };
    });
    if ('erro' in identidade) {
      googleByIp.record(ipKey);
      return res.status(401).json({ message: identidade.erro });
    }
    const user = (await readCollection<User>('users')).find((item) => item.email === identidade.email);
    if (!user) {
      googleByIp.record(ipKey);
      return res.status(404).json({
        message: `Não há conta com o e-mail ${identidade.email}. Use o e-mail que você passou ao consultor ou fale com ele.`
      });
    }
    if (isDemoEmail(user.email)) return res.status(403).json({ message: 'Entre na demonstração com a senha.' });
    // Só assinatura em dia (plano ativo e dentro da validade) entra pelo Google. Teste grátis, plano
    // vencido, cancelado ou com pagamento pendente continuam entrando com e-mail e senha.
    if (!(await assinaturaEmDia(user))) {
      return res.status(403).json({
        message:
          'O login com o Google é liberado para assinaturas em dia. Entre com seu e-mail e senha ou fale com o consultor.'
      });
    }
    if (await twoFactorEnabled(user.id)) return res.json(await twoFactorChallengeResponse(user.id));
    res.json({ user: publicUser(user), token: createSession(user.id) });
  })
);

/** Na tela da segunda etapa: manda (ou reenvia) o código no WhatsApp da conta. */
router.post(
  '/login/two-factor/whatsapp',
  wrap(async (req, res) => {
    const ipKey = req.ip ?? '';
    const blocked = twoFactorByIp.blockedFor(ipKey);
    if (blocked) return res.status(429).json(tooMany(blocked));
    const userId = await challengeUser(clean(req.body?.challenge));
    if (!userId) {
      twoFactorByIp.record(ipKey);
      return res.status(401).json({ message: 'A verificação expirou. Entre com a senha de novo.', restart: true });
    }
    const sent = await sendLoginCode(userId);
    if (!sent.ok) return res.status(sent.status).json({ message: sent.message, restart: false });
    res.json({ phone: sent.phone, expiresAt: sent.expiresAt });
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
        console.warn('[deliverydq] não foi possível enviar o e-mail de redefinição:', (error as Error).message);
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
      console.warn('[deliverydq] e-mail de confirmação não enviado:', (error as Error).message);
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
