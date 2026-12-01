import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { base32Decode, hotp, totpStep } from './totp';

const originalDataDir = process.env.DELIVERYDQ_DATA_DIR;
const originalSecret = process.env.SESSION_SECRET;
let pasta: string;
let fechar: (() => void) | undefined;
let servidor: Server | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const senha = await import('./password');
  await repositorio.writeCollection('users', [
    {
      id: 'u1',
      name: 'Ana Souza',
      email: 'ana@loja.com',
      password: senha.hashPassword('senha-da-ana'),
      businessId: 'b1',
      createdAt: ''
    },
    {
      id: 'demo',
      name: 'Demonstração',
      email: 'demo@deliverydq.ai',
      password: senha.hashPassword('deliverydq2026'),
      businessId: 'b2',
      createdAt: ''
    }
  ]);
  return { ...repositorio, ...senha, ...(await import('./twoFactor')), ...(await import('./passwordReset')) };
}

/** Código do aplicativo para o segredo em texto, num passo de 30 s relativo ao instante. */
const codigo = (segredo: string, instante: number, deslocamento = 0) =>
  hotp(base32Decode(segredo), totpStep(instante) + deslocamento);

/** Liga a 2FA da Ana e devolve o segredo e os códigos de recuperação. */
async function ativar(modulo: Awaited<ReturnType<typeof carregar>>, agora = new Date()) {
  const inicio = await modulo.startSetup('u1', 'ana@loja.com', agora);
  if ('error' in inicio) throw new Error(inicio.error);
  const confirmado = await modulo.confirmSetup('u1', codigo(inicio.secret, agora.getTime()), agora);
  if ('error' in confirmado) throw new Error(confirmado.error);
  return { segredo: inicio.secret, uri: inicio.uri, recuperacao: confirmado.recoveryCodes };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-2fa-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
});

afterEach(async () => {
  if (servidor) {
    servidor.close();
    await once(servidor, 'close');
    servidor = undefined;
  }
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
  else process.env.DELIVERYDQ_DATA_DIR = originalDataDir;
  if (originalSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSecret;
});

describe('ativação da verificação em duas etapas', () => {
  it('só liga depois do primeiro código e guarda o segredo criptografado e os códigos com hash', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const inicio = await modulo.startSetup('u1', 'ana@loja.com', agora);
    if ('error' in inicio) throw new Error(inicio.error);
    expect(inicio.uri).toContain('otpauth://totp/Delivery%20das%20Quebradas:ana%40loja.com');
    expect((await modulo.twoFactorStatus('u1')).enabled).toBe(false);

    expect(await modulo.confirmSetup('u1', '000000', agora)).toHaveProperty('error');
    const confirmado = await modulo.confirmSetup('u1', codigo(inicio.secret, agora.getTime()), agora);
    if ('error' in confirmado) throw new Error(confirmado.error);
    expect(confirmado.recoveryCodes).toHaveLength(10);
    expect(new Set(confirmado.recoveryCodes).size).toBe(10);
    expect(await modulo.twoFactorStatus('u1')).toMatchObject({
      enabled: true,
      recoveryRemaining: 10,
      secretUnreadable: false
    });

    const banco = JSON.stringify(await modulo.readCollection('two-factor'));
    expect(banco).not.toContain(inicio.secret);
    for (const item of confirmado.recoveryCodes) {
      expect(banco).not.toContain(item);
      expect(banco).not.toContain(item.replace('-', ''));
    }
    // O cadastro do usuário não ganha nada da 2FA (as rotas que devolvem o usuário não vazam o segredo).
    expect(JSON.stringify(await modulo.readCollection('users'))).not.toMatch(/secret|recovery/i);
  });

  it('a ativação vence em 15 minutos e não liga duas vezes', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const inicio = await modulo.startSetup('u1', 'ana@loja.com', agora);
    if ('error' in inicio) throw new Error(inicio.error);
    const depois = new Date(agora.getTime() + 16 * 60_000);
    expect(await modulo.confirmSetup('u1', codigo(inicio.secret, depois.getTime()), depois)).toEqual({
      error: expect.stringMatching(/expirou/)
    });
    await ativar(modulo, agora);
    expect(await modulo.startSetup('u1', 'ana@loja.com', agora)).toEqual({
      error: expect.stringMatching(/já está ativ/)
    });
  });
});

describe('conferência do código', () => {
  it('o mesmo código do aplicativo não vale duas vezes (anti-replay)', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const { segredo } = await ativar(modulo, agora);
    // O código usado na ativação já não vale.
    expect(await modulo.verifySecondFactor('u1', codigo(segredo, agora.getTime()), agora)).toMatchObject({
      ok: false,
      reason: 'invalid'
    });
    const daqui30s = new Date(agora.getTime() + 30_000);
    const proximo = codigo(segredo, daqui30s.getTime());
    expect(await modulo.verifySecondFactor('u1', proximo, daqui30s)).toMatchObject({ ok: true, method: 'totp' });
    expect(await modulo.verifySecondFactor('u1', proximo, daqui30s)).toMatchObject({ ok: false });
    // Duas requisições ao mesmo tempo com o mesmo código: só uma passa.
    const depois = new Date(agora.getTime() + 60_000);
    const outro = codigo(segredo, depois.getTime());
    const resultados = await Promise.all([
      modulo.verifySecondFactor('u1', outro, depois),
      modulo.verifySecondFactor('u1', outro, depois)
    ]);
    expect(resultados.filter((item) => item.ok)).toHaveLength(1);
  });

  it('cada código de recuperação vale uma vez só, com ou sem hífen e maiúsculas', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const { recuperacao } = await ativar(modulo, agora);
    expect(await modulo.verifySecondFactor('u1', recuperacao[3].toUpperCase().replace('-', ' '), agora)).toEqual({
      ok: true,
      method: 'recovery',
      recoveryRemaining: 9
    });
    expect(await modulo.verifySecondFactor('u1', recuperacao[3], agora)).toMatchObject({
      ok: false,
      reason: 'invalid'
    });
    expect(await modulo.verifySecondFactor('u1', recuperacao[4], agora)).toMatchObject({
      ok: true,
      recoveryRemaining: 8
    });
    expect((await modulo.twoFactorStatus('u1')).recoveryRemaining).toBe(8);

    // Gerar códigos novos invalida os antigos.
    const novos = await modulo.regenerateRecoveryCodes('u1', agora);
    expect(novos).toHaveLength(10);
    expect(await modulo.verifySecondFactor('u1', recuperacao[5], agora)).toMatchObject({ ok: false });
    expect(await modulo.verifySecondFactor('u1', novos![0], agora)).toMatchObject({ ok: true, recoveryRemaining: 9 });
  });

  it('bloqueia a conta depois de 10 códigos errados em 15 minutos', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const { segredo } = await ativar(modulo, agora);
    for (let i = 0; i < modulo.MAX_ACCOUNT_FAILURES; i++)
      expect(await modulo.verifySecondFactor('u1', '000000', agora)).toMatchObject({ ok: false, reason: 'invalid' });
    const certo = codigo(segredo, agora.getTime() + 30_000);
    expect(await modulo.verifySecondFactor('u1', certo, agora)).toMatchObject({ ok: false, reason: 'blocked' });
    const depois = new Date(agora.getTime() + modulo.FAILURE_WINDOW_MS + 1000);
    expect(await modulo.verifySecondFactor('u1', codigo(segredo, depois.getTime()), depois)).toMatchObject({
      ok: true
    });
  });
});

describe('desafio do login', () => {
  it('vale uma vez só, vence em 5 minutos e não guarda o código em texto', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const { segredo } = await ativar(modulo, agora);
    const desafio = await modulo.createChallenge('u1', agora);
    expect(JSON.stringify(await modulo.readCollection('two-factor-challenges'))).not.toContain(desafio.token);

    const em30s = new Date(agora.getTime() + 30_000);
    expect(await modulo.redeemChallenge(desafio.token, codigo(segredo, em30s.getTime()), em30s)).toMatchObject({
      ok: true,
      userId: 'u1'
    });
    const em60s = new Date(agora.getTime() + 60_000);
    expect(await modulo.redeemChallenge(desafio.token, codigo(segredo, em60s.getTime()), em60s)).toMatchObject({
      ok: false,
      restart: true
    });

    const vencido = await modulo.createChallenge('u1', agora);
    const depois = new Date(agora.getTime() + modulo.CHALLENGE_TTL_MS + 1000);
    expect(await modulo.redeemChallenge(vencido.token, codigo(segredo, depois.getTime()), depois)).toMatchObject({
      ok: false,
      status: 401,
      restart: true
    });
  });

  it('5 códigos errados derrubam o desafio, mesmo que o próximo esteja certo', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const { segredo } = await ativar(modulo, agora);
    const desafio = await modulo.createChallenge('u1', agora);
    for (let i = 1; i < modulo.MAX_CHALLENGE_ATTEMPTS; i++)
      expect(await modulo.redeemChallenge(desafio.token, '111111', agora)).toMatchObject({ ok: false, status: 400 });
    expect(await modulo.redeemChallenge(desafio.token, '111111', agora)).toMatchObject({ ok: false, restart: true });
    const em30s = new Date(agora.getTime() + 30_000);
    expect(await modulo.redeemChallenge(desafio.token, codigo(segredo, em30s.getTime()), em30s)).toMatchObject({
      ok: false,
      restart: true
    });
  });

  it('um desafio novo substitui o anterior da mesma conta', async () => {
    const modulo = await carregar();
    const agora = new Date('2026-10-29T12:00:00Z');
    const { segredo } = await ativar(modulo, agora);
    const primeiro = await modulo.createChallenge('u1', agora);
    await modulo.createChallenge('u1', agora);
    const em30s = new Date(agora.getTime() + 30_000);
    expect(await modulo.redeemChallenge(primeiro.token, codigo(segredo, em30s.getTime()), em30s)).toMatchObject({
      ok: false,
      restart: true
    });
  });
});

describe('login em duas etapas (rotas)', () => {
  async function api() {
    const modulo = await carregar();
    const express = (await import('express')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/auth', (await import('../routes/auth')).default);
    app.use('/api/security', (await import('../routes/security')).default);
    servidor = app.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    const post = async (path: string, body: unknown, token?: string) => {
      const response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'x-session-token': token } : {}) },
        body: JSON.stringify(body)
      });
      return { status: response.status, body: (await response.json()) as Record<string, unknown> };
    };
    return { modulo, post };
  }

  it('a senha certa devolve só o desafio; a sessão sai depois do código', async () => {
    const { modulo, post } = await api();
    const { segredo, recuperacao } = await ativar(modulo);

    const login = await post('/api/auth/login', { email: 'ana@loja.com', password: 'senha-da-ana' });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({ twoFactorRequired: true });
    expect(login.body.token).toBeUndefined();
    expect(login.body.user).toBeUndefined();

    // O desafio não é sessão: não abre rota autenticada.
    const comDesafio = await fetch(
      `http://127.0.0.1:${(servidor!.address() as AddressInfo).port}/api/security/two-factor`,
      { headers: { 'x-session-token': String(login.body.challenge) } }
    );
    expect(comDesafio.status).toBe(401);

    expect((await post('/api/auth/login/two-factor', { challenge: login.body.challenge, code: '000000' })).status).toBe(
      400
    );
    // Passo seguinte ao usado na ativação (a janela aceita ±1).
    const certo = await post('/api/auth/login/two-factor', {
      challenge: login.body.challenge,
      code: codigo(segredo, Date.now(), 1)
    });
    expect(certo.status).toBe(200);
    expect(certo.body).toMatchObject({ user: { email: 'ana@loja.com' }, method: 'totp' });
    expect(typeof certo.body.token).toBe('string');

    // Com código de recuperação, num desafio novo.
    const denovo = await post('/api/auth/login', { email: 'ana@loja.com', password: 'senha-da-ana' });
    const recuperado = await post('/api/auth/login/two-factor', {
      challenge: denovo.body.challenge,
      code: recuperacao[0]
    });
    expect(recuperado.body).toMatchObject({ method: 'recovery', recoveryRemaining: 9 });

    // Senha errada não abre desafio.
    expect((await post('/api/auth/login', { email: 'ana@loja.com', password: 'errada' })).status).toBe(401);
  });

  it('redefinir a senha pelo "esqueci minha senha" não desliga a 2FA', async () => {
    const { modulo, post } = await api();
    await ativar(modulo);
    const token = await modulo.createPasswordReset('u1');
    expect(await modulo.redeemPasswordReset(token, 'senha-nova-da-ana')).toHaveProperty('user');
    expect((await modulo.twoFactorStatus('u1')).enabled).toBe(true);
    const login = await post('/api/auth/login', { email: 'ana@loja.com', password: 'senha-nova-da-ana' });
    expect(login.body).toMatchObject({ twoFactorRequired: true });
    expect(login.body.token).toBeUndefined();
  });

  it('desativar exige senha e código', async () => {
    const { modulo, post } = await api();
    const { segredo } = await ativar(modulo);
    const login = await post('/api/auth/login', { email: 'ana@loja.com', password: 'senha-da-ana' });
    const sessao = String(
      (
        await post('/api/auth/login/two-factor', {
          challenge: login.body.challenge,
          code: codigo(segredo, Date.now(), 1)
        })
      ).body.token
    );
    expect(
      (
        await post(
          '/api/security/two-factor/disable',
          { password: 'errada', code: codigo(segredo, Date.now(), -1) },
          sessao
        )
      ).status
    ).toBe(400);
    expect(
      (await post('/api/security/two-factor/disable', { password: 'senha-da-ana', code: '123456' }, sessao)).status
    ).toBe(400);
    expect((await modulo.twoFactorStatus('u1')).enabled).toBe(true);
    // O código do aplicativo da janela já foi usado no login (anti-replay): desativa com um de recuperação.
    const recuperacao = await modulo.regenerateRecoveryCodes('u1');
    expect(
      (await post('/api/security/two-factor/disable', { password: 'senha-da-ana', code: recuperacao![0] }, sessao))
        .status
    ).toBe(200);
    expect((await modulo.twoFactorStatus('u1')).enabled).toBe(false);
    const semCodigo = await post('/api/auth/login', { email: 'ana@loja.com', password: 'senha-da-ana' });
    expect(typeof semCodigo.body.token).toBe('string');
  });

  it('a conta de demonstração não liga a 2FA e nunca pede código', async () => {
    const { modulo, post } = await api();
    const login = await post('/api/auth/login', { email: 'demo@deliverydq.ai', password: 'deliverydq2026' });
    expect(typeof login.body.token).toBe('string');
    expect(
      (await post('/api/security/two-factor/setup', { password: 'deliverydq2026' }, String(login.body.token))).status
    ).toBe(400);
    // Mesmo que um banco copiado traga a 2FA ligada na demonstração, o login não trava.
    await modulo.startSetup('demo', 'demo@deliverydq.ai');
    await modulo.mutateCollection<{ id: string; pendingSecretEncrypted?: string; secretEncrypted?: string }, undefined>(
      'two-factor',
      (items) => ({
        items: items.map((item) => ({ ...item, secretEncrypted: item.pendingSecretEncrypted })),
        result: undefined
      })
    );
    expect(await modulo.twoFactorEnabled('demo')).toBe(true);
    const outra = await post('/api/auth/login', { email: 'demo@deliverydq.ai', password: 'deliverydq2026' });
    expect(typeof outra.body.token).toBe('string');
  });
});

describe('código pelo WhatsApp', () => {
  /** WhatsApp de mentira: guarda as mensagens para o teste ler o código. */
  function whatsapp() {
    const mensagens: { para: string; texto: string }[] = [];
    const enviar = async (para: string, texto: string) => {
      mensagens.push({ para, texto });
    };
    const ultimoCodigo = () => mensagens.at(-1)!.texto.match(/\*(\d{6})\*/)![1];
    return { mensagens, enviar, ultimoCodigo };
  }

  async function ligarWhatsapp(
    modulo: Awaited<ReturnType<typeof carregar>>,
    zap: ReturnType<typeof whatsapp>,
    agora: Date
  ) {
    const enviado = await modulo.sendWhatsappCode('u1', 'setup', zap.enviar, '5521970316482', agora);
    expect(enviado).toMatchObject({ ok: true, phone: '(21) •••••-6482' });
    return modulo.confirmWhatsappSetup('u1', zap.ultimoCodigo(), agora);
  }

  it('liga com o código mandado ao número e devolve os códigos de recuperação', async () => {
    const modulo = await carregar();
    const zap = whatsapp();
    const agora = new Date('2026-11-21T12:00:00Z');
    const ligado = await ligarWhatsapp(modulo, zap, agora);
    expect('recoveryCodes' in ligado && ligado.recoveryCodes).toHaveLength(10);
    expect(zap.mensagens[0].para).toBe('5521970316482');
    const situacao = await modulo.twoFactorStatus('u1');
    expect(situacao).toMatchObject({ enabled: true, whatsapp: true, totp: false, whatsappPhone: '(21) •••••-6482' });
    // Só o hash do código fica no banco.
    const registro = await modulo.twoFactorRecord('u1');
    expect(JSON.stringify(registro)).not.toContain(zap.ultimoCodigo());
  });

  it('no login, o código do WhatsApp vale uma vez e vence em 5 minutos', async () => {
    const modulo = await carregar();
    const zap = whatsapp();
    const agora = new Date('2026-11-21T12:00:00Z');
    await ligarWhatsapp(modulo, zap, agora);

    const desafio = await modulo.createChallenge('u1', agora);
    const depois = new Date(agora.getTime() + 2 * 60_000);
    await modulo.sendWhatsappCode('u1', 'login', zap.enviar, undefined, depois);
    const codigoLogin = zap.ultimoCodigo();
    expect(zap.mensagens.at(-1)!.texto).toContain('entrar no Delivery das Quebradas');
    const entrou = await modulo.redeemChallenge(desafio.token, codigoLogin, depois);
    expect(entrou).toMatchObject({ ok: true, userId: 'u1', method: 'whatsapp' });

    // Reusar o mesmo código num desafio novo não passa.
    const outro = await modulo.createChallenge('u1', depois);
    expect(await modulo.redeemChallenge(outro.token, codigoLogin, depois)).toMatchObject({ ok: false });

    // Código novo, mas usado depois de 5 minutos: vencido.
    const maisTarde = new Date(depois.getTime() + 2 * 60_000);
    await modulo.sendWhatsappCode('u1', 'login', zap.enviar, undefined, maisTarde);
    const terceiro = await modulo.createChallenge('u1', new Date(maisTarde.getTime() + 5 * 60_000 + 1000));
    expect(
      await modulo.redeemChallenge(
        terceiro.token,
        zap.ultimoCodigo(),
        new Date(maisTarde.getTime() + 5 * 60_000 + 2000)
      )
    ).toMatchObject({ ok: false });
  });

  it('um código por minuto, e o número já ligado não é trocado sem remover antes', async () => {
    const modulo = await carregar();
    const zap = whatsapp();
    const agora = new Date('2026-11-21T12:00:00Z');
    await ligarWhatsapp(modulo, zap, agora);
    const logo = new Date(agora.getTime() + 61_000);
    expect(await modulo.sendWhatsappCode('u1', 'login', zap.enviar, undefined, logo)).toMatchObject({ ok: true });
    expect(
      await modulo.sendWhatsappCode('u1', 'login', zap.enviar, undefined, new Date(logo.getTime() + 10_000))
    ).toMatchObject({ ok: false, status: 429 });
    expect(
      await modulo.sendWhatsappCode('u1', 'setup', zap.enviar, '5521999990000', new Date(logo.getTime() + 120_000))
    ).toMatchObject({ ok: false, status: 409 });
  });

  it('aplicativo e WhatsApp juntos: os dois entram, e tirar um mantém o outro', async () => {
    const modulo = await carregar();
    const zap = whatsapp();
    const agora = new Date('2026-11-21T12:00:00Z');
    const ligado = await ligarWhatsapp(modulo, zap, agora);
    // O aplicativo entra depois e mantém os mesmos códigos de recuperação.
    const inicio = await modulo.startSetup('u1', 'ana@loja.com', agora);
    if ('error' in inicio) throw new Error(inicio.error);
    const app = await modulo.confirmSetup('u1', codigo(inicio.secret, agora.getTime()), agora);
    expect(app).toEqual({ recoveryCodes: [] });
    expect(await modulo.twoFactorStatus('u1')).toMatchObject({ totp: true, whatsapp: true, recoveryRemaining: 10 });
    expect('recoveryCodes' in ligado && ligado.recoveryCodes).toHaveLength(10);

    const depois = new Date(agora.getTime() + 90_000);
    expect(await modulo.verifySecondFactor('u1', codigo(inicio.secret, depois.getTime()), depois)).toMatchObject({
      ok: true,
      method: 'totp'
    });

    await modulo.removeTwoFactorMethod('u1', 'whatsapp');
    expect(await modulo.twoFactorStatus('u1')).toMatchObject({ enabled: true, totp: true, whatsapp: false });
    await modulo.removeTwoFactorMethod('u1', 'totp');
    expect(await modulo.twoFactorEnabled('u1')).toBe(false);
  });
});
