import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { telefoneValido } from '../../src/utils/redeEntregadores';
import { AttemptLimiter, minutesText } from '../auth/attempts';
import { googleClientId, verificarTokenGoogle } from '../auth/google';
import { hashPassword, verifyPassword } from '../auth/password';
import { publicOrigin } from '../auth/passwordReset';
import { emailConfigured, passwordResetEmail, sendEmail } from '../services/email';
import {
  clienteDaSessao,
  clientePorEmail,
  criarCodigoDeSenha,
  usarCodigoDeSenha,
  clientePorId,
  clientePublico,
  criarCliente,
  criarSessaoCliente,
  excluirCliente,
  mudarCliente,
  type ClienteApp
} from '../services/contaCliente';
import { wrap } from '../utils/asyncHandler';

/**
 * Conta do cliente do app (quem pede): criar conta por e-mail (com celular obrigatório) ou pelo Google, entrar,
 * ver e mudar os dados e excluir a conta. Sessão no cabeçalho x-cliente-token.
 */
const router = Router();

const SENHA_MINIMA = 8;
const porIp = new AttemptLimiter(30, 15 * 60_000);
const entrarPorEmail = new AttemptLimiter(8, 15 * 60_000);
const cadastroPorIp = new AttemptLimiter(10, 60 * 60_000);
const esqueciPorIp = new AttemptLimiter(5, 15 * 60_000);
const esqueciPorEmail = new AttemptLimiter(3, 60 * 60_000);
const muitas = (ms: number) => ({ message: `Muitas tentativas. Aguarde ${minutesText(ms)} e tente de novo.` });

const texto = (valor: unknown, max = 120) => (typeof valor === 'string' ? valor.trim().slice(0, max) : '');
const emailValido = (valor: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor);
const resposta = (cliente: ClienteApp) => ({ token: criarSessaoCliente(cliente.id), cliente: clientePublico(cliente) });

type ClienteRequest = Request & { clienteId?: string };

function exigirCliente(req: ClienteRequest, res: Response, next: NextFunction) {
  const id = clienteDaSessao(req.header('x-cliente-token'));
  if (!id) return res.status(401).json({ message: 'Entre na sua conta para continuar.' });
  req.clienteId = id;
  next();
}

/** O que a tela de entrada precisa saber: se oferece o Google. */
router.get('/opcoes', (_req, res) => {
  res.json({ googleClientId: googleClientId() || null });
});

router.post(
  '/cadastro',
  wrap(async (req, res) => {
    const ip = req.ip ?? '';
    const bloqueado = cadastroPorIp.blockedFor(ip);
    if (bloqueado) return res.status(429).json(muitas(bloqueado));
    const nome = texto(req.body?.nome, 80);
    const email = texto(req.body?.email, 160).toLowerCase();
    const celular = telefoneValido(texto(req.body?.celular, 24));
    const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
    if (nome.length < 2) return res.status(400).json({ message: 'Informe seu nome.' });
    if (!emailValido(email)) return res.status(400).json({ message: 'Informe um e-mail válido.' });
    if (!celular) return res.status(400).json({ message: 'Informe um celular válido com DDD, como (11) 91234-5678.' });
    if (senha.length < SENHA_MINIMA)
      return res.status(400).json({ message: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.` });
    cadastroPorIp.record(ip);
    const agora = new Date().toISOString();
    const criado = await criarCliente({
      id: randomUUID(),
      nome,
      email,
      celular,
      senha: hashPassword(senha),
      criadoEm: agora,
      atualizadoEm: agora
    });
    if ('erro' in criado) return res.status(409).json({ message: criado.erro });
    res.status(201).json(resposta(criado));
  })
);

router.post(
  '/entrar',
  wrap(async (req, res) => {
    const email = texto(req.body?.email, 160).toLowerCase();
    const ip = req.ip ?? '';
    const bloqueado = Math.max(entrarPorEmail.blockedFor(email), porIp.blockedFor(ip));
    if (bloqueado) return res.status(429).json(muitas(bloqueado));
    const cliente = await clientePorEmail(email);
    const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
    if (!cliente?.senha || !verifyPassword(senha, cliente.senha)) {
      entrarPorEmail.record(email);
      porIp.record(ip);
      if (cliente && !cliente.senha)
        return res.status(401).json({ message: 'Esta conta foi criada pelo Google. Use o botão do Google.' });
      return res.status(401).json({ message: 'E-mail ou senha não conferem.' });
    }
    entrarPorEmail.reset(email);
    res.json(resposta(cliente));
  })
);

/**
 * Entrar pelo Google. Conta existente com o mesmo e-mail: entra. Conta nova: precisa do celular; sem ele, a
 * resposta pede o número e a tela manda de novo o mesmo token com o celular.
 */
router.post(
  '/google',
  wrap(async (req, res) => {
    const ip = req.ip ?? '';
    const bloqueado = porIp.blockedFor(ip);
    if (bloqueado) return res.status(429).json(muitas(bloqueado));
    const identidade = await verificarTokenGoogle(texto(req.body?.credential, 4096)).catch((error) => {
      console.warn('[deliverydq] cliente pelo Google:', (error as Error).message);
      return { erro: 'Não foi possível falar com o Google agora. Tente de novo ou use o e-mail.' };
    });
    if ('erro' in identidade) {
      porIp.record(ip);
      return res.status(401).json({ message: identidade.erro });
    }
    const email = identidade.email.toLowerCase();
    const existente = await clientePorEmail(email);
    if (existente) {
      if (!existente.google) await mudarCliente(existente.id, (atual) => ({ ...atual, google: true }));
      return res.json(resposta(existente));
    }
    const celular = telefoneValido(texto(req.body?.celular, 24));
    if (!celular) return res.json({ precisaCelular: true, nome: identidade.nome, email });
    const agora = new Date().toISOString();
    const criado = await criarCliente({
      id: randomUUID(),
      nome: texto(req.body?.nome, 80) || identidade.nome || email.split('@')[0],
      email,
      celular,
      google: true,
      criadoEm: agora,
      atualizadoEm: agora
    });
    if ('erro' in criado) return res.status(409).json({ message: criado.erro });
    res.status(201).json(resposta(criado));
  })
);

/**
 * Esqueci a senha: manda por e-mail um link (vale 1 hora) para criar uma senha nova. A resposta é a mesma com ou
 * sem conta, para ninguém descobrir quem tem cadastro. Sem e-mail ligado no servidor, avisa para falar com o atendimento.
 */
router.post(
  '/senha/esqueci',
  wrap(async (req, res) => {
    if (!emailConfigured())
      return res.status(503).json({
        message: 'A troca de senha por e-mail ainda não está disponível. Fale com o atendimento para trocar a senha.'
      });
    const ip = req.ip ?? '';
    const email = texto(req.body?.email, 160).toLowerCase();
    const bloqueado = Math.max(esqueciPorIp.blockedFor(ip), esqueciPorEmail.blockedFor(email));
    if (bloqueado) return res.status(429).json(muitas(bloqueado));
    if (!emailValido(email)) return res.status(400).json({ message: 'Informe um e-mail válido.' });
    esqueciPorIp.record(ip);
    esqueciPorEmail.record(email);
    const cliente = await clientePorEmail(email);
    if (cliente) {
      const codigo = await criarCodigoDeSenha(cliente.id);
      const link = `${publicOrigin(req)}/pedir?senha=${encodeURIComponent(codigo)}`;
      await sendEmail({ to: cliente.email, ...passwordResetEmail(cliente.nome, link) }).catch((error) =>
        console.warn('[deliverydq] e-mail de senha do cliente não enviado:', (error as Error).message)
      );
    }
    res.json({ message: 'Se houver uma conta com este e-mail, enviamos o link para criar uma senha nova.' });
  })
);

/** Senha nova pelo link do e-mail: troca a senha e já entra. */
router.post(
  '/senha/nova',
  wrap(async (req, res) => {
    const ip = req.ip ?? '';
    const bloqueado = porIp.blockedFor(ip);
    if (bloqueado) return res.status(429).json(muitas(bloqueado));
    const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
    if (senha.length < SENHA_MINIMA)
      return res.status(400).json({ message: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.` });
    const clienteId = await usarCodigoDeSenha(texto(req.body?.codigo, 200));
    if (!clienteId) {
      porIp.record(ip);
      return res.status(400).json({ message: 'Este link é inválido ou já venceu. Peça um link novo.' });
    }
    const mudado = await mudarCliente(clienteId, (atual) => ({ ...atual, senha: hashPassword(senha) }));
    if (!mudado || 'erro' in mudado) return res.status(404).json({ message: 'Conta não encontrada.' });
    res.json(resposta(mudado));
  })
);

router.get(
  '/eu',
  exigirCliente,
  wrap(async (req: ClienteRequest, res) => {
    const cliente = await clientePorId(req.clienteId!);
    if (!cliente) return res.status(401).json({ message: 'Entre na sua conta para continuar.' });
    res.json({ cliente: clientePublico(cliente) });
  })
);

router.put(
  '/eu',
  exigirCliente,
  wrap(async (req: ClienteRequest, res) => {
    const nome = texto(req.body?.nome, 80);
    const celular = telefoneValido(texto(req.body?.celular, 24));
    if (nome.length < 2) return res.status(400).json({ message: 'Informe seu nome.' });
    if (!celular) return res.status(400).json({ message: 'Informe um celular válido com DDD.' });
    const mudado = await mudarCliente(req.clienteId!, (atual, todos) =>
      todos.some((item) => item.id !== atual.id && item.celular === celular)
        ? { erro: 'Este celular já está em outra conta.' }
        : { ...atual, nome, celular }
    );
    if (!mudado) return res.status(401).json({ message: 'Entre na sua conta para continuar.' });
    if ('erro' in mudado) return res.status(409).json({ message: mudado.erro });
    res.json({ cliente: clientePublico(mudado) });
  })
);

/** Exclui a conta (LGPD). Os pedidos já feitos continuam com a loja, como manda a lei fiscal. */
router.delete(
  '/eu',
  exigirCliente,
  wrap(async (req: ClienteRequest, res) => {
    await excluirCliente(req.clienteId!);
    res.json({ ok: true });
  })
);

export default router;
