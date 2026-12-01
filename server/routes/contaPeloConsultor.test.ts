import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { User } from '../../src/types';

/** Cadastro fechado: o consultor (administrador) cria as contas; login com o Google só para assinatura em dia. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
const fetchOriginal = globalThis.fetch;
const CLIENT_ID = 'cliente-teste.apps.googleusercontent.com';
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;
let chavePrivada: KeyObject;
let chavePublicaJwk: Record<string, unknown>;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const { createApp } = await import('../app');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, sessao?: string) => {
    const resposta = await fetchOriginal(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(sessao ? { 'x-session-token': sessao } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: (await resposta.json().catch(() => null)) as Record<string, any> };
  };
  /** Conta de administrador: cadastrada com o cadastro aberto e promovida direto no banco. */
  const criarAdmin = async () => {
    const resposta = await chamar('POST', '/api/auth/register', {
      name: 'Consultor',
      email: 'consultor@deliverydq.test',
      password: 'senha-do-consultor',
      businessName: 'Delivery das Quebradas'
    });
    expect(resposta.status).toBe(201);
    await repositorio.mutateCollection<User, undefined>('users', (users) => ({
      items: users.map((user) => (user.id === resposta.corpo.user.id ? { ...user, role: 'admin' as const } : user)),
      result: undefined
    }));
    // O painel de administração exige a verificação em duas etapas do administrador.
    await repositorio.writeCollection('two-factor', [
      {
        id: resposta.corpo.user.id,
        userId: resposta.corpo.user.id,
        whatsappPhone: '5521900000000',
        recoveryCodes: [],
        updatedAt: new Date().toISOString()
      }
    ]);
    return resposta.corpo.token as string;
  };
  return { chamar, criarAdmin, repositorio };
}

/** ID token do Google assinado com a chave do teste (o servidor busca a pública no "Google" simulado). */
function tokenGoogle(dados: Record<string, unknown> = {}, cabecalho: Record<string, unknown> = {}) {
  const agora = Math.floor(Date.now() / 1000);
  const parte = (objeto: object) => Buffer.from(JSON.stringify(objeto)).toString('base64url');
  const inicio = `${parte({ alg: 'RS256', kid: 'chave-1', typ: 'JWT', ...cabecalho })}.${parte({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    iat: agora,
    exp: agora + 3600,
    email: 'ana@loja.com',
    email_verified: true,
    name: 'Ana',
    ...dados
  })}`;
  return `${inicio}.${sign('RSA-SHA256', Buffer.from(inicio), chavePrivada).toString('base64url')}`;
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-consultor-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
  process.env.PUBLIC_APP_URL = 'https://app.exemplo.com';
  delete process.env.RESEND_API_KEY;
  delete process.env.CADASTRO_ABERTO;
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  const par = generateKeyPairSync('rsa', { modulusLength: 2048 });
  chavePrivada = par.privateKey;
  chavePublicaJwk = { ...par.publicKey.export({ format: 'jwk' }), kid: 'chave-1', alg: 'RS256', use: 'sig' };
  vi.stubGlobal('fetch', async (url: string | URL, opcoes?: RequestInit) => {
    if (String(url).startsWith('https://www.googleapis.com/oauth2/v3/certs'))
      return new Response(JSON.stringify({ keys: [chavePublicaJwk] }), {
        status: 200,
        headers: { 'Cache-Control': 'public, max-age=3600' }
      });
    return fetchOriginal(url, opcoes);
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

const cliente = { name: 'Ana Souza', email: 'Ana@Loja.com ', businessName: 'Pizzaria Bella' };

describe('cadastro fechado', () => {
  it('com CADASTRO_ABERTO=0 a tela de cadastro é recusada e as opções avisam', async () => {
    process.env.CADASTRO_ABERTO = '0';
    const { chamar } = await iniciar();
    const cadastro = await chamar('POST', '/api/auth/register', {
      name: 'Ana',
      email: 'ana@loja.com',
      password: 'senha-forte-123',
      businessName: 'Pizzaria'
    });
    expect(cadastro.status).toBe(403);
    expect(cadastro.corpo.message).toMatch(/consultor/);
    expect((await chamar('GET', '/api/auth/options')).corpo).toEqual({
      cadastroAberto: false,
      googleClientId: CLIENT_ID
    });
  });

  it('sem a variável, o cadastro continua aberto (app instalado e desenvolvimento)', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const { chamar } = await iniciar();
    expect((await chamar('GET', '/api/auth/options')).corpo).toEqual({ cadastroAberto: true, googleClientId: null });
  });
});

describe('conta criada pelo consultor', () => {
  it('gera senha provisória que entra, marca a conta e some ao trocar a senha', async () => {
    const { chamar, criarAdmin } = await iniciar();
    const admin = await criarAdmin();
    process.env.CADASTRO_ABERTO = '0';

    const criada = await chamar('POST', '/api/access/admin/users', cliente, admin);
    expect(criada.status).toBe(201);
    expect(criada.corpo.user.email).toBe('ana@loja.com');
    expect(criada.corpo.user.password).toBeUndefined();
    const senha = criada.corpo.password as string;
    expect(senha).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);

    const login = await chamar('POST', '/api/auth/login', { email: 'ana@loja.com', password: senha });
    expect(login.status).toBe(200);
    expect(login.corpo.user.senhaProvisoria).toBe(true);
    const painel = await chamar('GET', '/api/dashboard', undefined, login.corpo.token);
    expect(painel.corpo.user.senhaProvisoria).toBe(true);
    expect(painel.corpo.business.name).toBe('Pizzaria Bella');

    const troca = await chamar(
      'POST',
      '/api/auth/password/change',
      { currentPassword: senha, newPassword: 'minha-senha-nova' },
      login.corpo.token
    );
    expect(troca.status).toBe(200);
    const depois = await chamar('GET', '/api/dashboard', undefined, troca.corpo.token);
    expect(depois.corpo.user.senhaProvisoria).toBeUndefined();
  });

  it('só o administrador cria, e o e-mail não pode repetir', async () => {
    const { chamar, criarAdmin } = await iniciar();
    const admin = await criarAdmin();
    const comum = await chamar('POST', '/api/auth/register', {
      name: 'Bruno',
      email: 'bruno@loja.com',
      password: 'senha-forte-123',
      businessName: 'Lanches'
    });
    expect((await chamar('POST', '/api/access/admin/users', cliente, comum.corpo.token)).status).toBe(403);
    expect((await chamar('POST', '/api/access/admin/users', cliente)).status).toBe(401);
    expect((await chamar('POST', '/api/access/admin/users', cliente, admin)).status).toBe(201);
    expect((await chamar('POST', '/api/access/admin/users', cliente, admin)).status).toBe(409);
    expect((await chamar('POST', '/api/access/admin/users', { ...cliente, email: 'sem-arroba' }, admin)).status).toBe(
      400
    );
  });
});

describe('login com o Google', () => {
  async function clienteComConta() {
    const contexto = await iniciar();
    const admin = await contexto.criarAdmin();
    const criada = await contexto.chamar('POST', '/api/access/admin/users', cliente, admin);
    return { ...contexto, admin, userId: criada.corpo.user.id as string };
  }

  it('assinatura em dia entra; teste grátis, vencida ou cancelada não', async () => {
    const { chamar, admin, userId } = await clienteComConta();

    const emTeste = await chamar('POST', '/api/auth/google', { credential: tokenGoogle() });
    expect(emTeste.status).toBe(403);
    expect(emTeste.corpo.message).toMatch(/assinaturas em dia/);

    const amanha = new Date(Date.now() + 86_400_000).toISOString();
    await chamar(
      'PUT',
      `/api/access/admin/users/${userId}/subscriptions/crm`,
      { status: 'active', currentPeriodEndsAt: amanha },
      admin
    );
    const emDia = await chamar('POST', '/api/auth/google', { credential: tokenGoogle() });
    expect(emDia.status).toBe(200);
    expect(emDia.corpo.user.email).toBe('ana@loja.com');
    expect((await chamar('GET', '/api/dashboard', undefined, emDia.corpo.token)).status).toBe(200);

    const ontem = new Date(Date.now() - 86_400_000).toISOString();
    await chamar(
      'PUT',
      `/api/access/admin/users/${userId}/subscriptions/crm`,
      { status: 'active', currentPeriodEndsAt: ontem },
      admin
    );
    expect((await chamar('POST', '/api/auth/google', { credential: tokenGoogle() })).status).toBe(403);

    await chamar('PUT', `/api/access/admin/users/${userId}/subscriptions/crm`, { status: 'cancelled' }, admin);
    expect((await chamar('POST', '/api/auth/google', { credential: tokenGoogle() })).status).toBe(403);
  });

  it('o administrador entra pelo Google sem plano', async () => {
    const { chamar } = await clienteComConta();
    const resposta = await chamar('POST', '/api/auth/google', {
      credential: tokenGoogle({ email: 'consultor@deliverydq.test' })
    });
    expect(resposta.status).toBe(200);
  });

  it('e-mail sem conta não cria conta nova', async () => {
    const { chamar, repositorio } = await clienteComConta();
    const resposta = await chamar('POST', '/api/auth/google', {
      credential: tokenGoogle({ email: 'outra@pessoa.com' })
    });
    expect(resposta.status).toBe(404);
    expect((await repositorio.readCollection<User>('users')).some((user) => user.email === 'outra@pessoa.com')).toBe(
      false
    );
  });

  it('recusa token adulterado, de outro sistema, vencido ou com e-mail não verificado', async () => {
    const { chamar } = await clienteComConta();
    const google = (credential: string) => chamar('POST', '/api/auth/google', { credential });
    const [cabecalho, , assinatura] = tokenGoogle().split('.');
    const outroCorpo = tokenGoogle({ email: 'consultor@deliverydq.test' }).split('.')[1];
    expect((await google(`${cabecalho}.${outroCorpo}.${assinatura}`)).status).toBe(401);
    expect((await google(tokenGoogle({ aud: 'outro-sistema' }))).status).toBe(401);
    expect((await google(tokenGoogle({ iss: 'https://evil.example' }))).status).toBe(401);
    expect((await google(tokenGoogle({ exp: Math.floor(Date.now() / 1000) - 3600 }))).status).toBe(401);
    expect((await google(tokenGoogle({ email_verified: false }))).status).toBe(401);
    expect((await google(tokenGoogle({}, { alg: 'none' }))).status).toBe(401);
    expect((await google('nao-e-um-token')).status).toBe(401);
  });

  it('sem GOOGLE_CLIENT_ID o login com o Google fica desligado', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const { chamar } = await iniciar();
    expect((await chamar('POST', '/api/auth/google', { credential: tokenGoogle() })).status).toBe(401);
  });
});
