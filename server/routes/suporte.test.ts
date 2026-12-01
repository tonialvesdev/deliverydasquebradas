import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const usuario = (id: string, businessId: string, extra: Partial<User> = {}): User => ({
  id,
  name: id,
  email: `${id}@exemplo.com`,
  businessId,
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x',
  ...extra
});
const loja = (id: string, userId: string, name: string) =>
  ({
    id,
    userId,
    name,
    city: 'Rio',
    state: 'RJ',
    secondarySalesChannels: [],
    createdAt: '2026-01-01T00:00:00.000Z'
  }) as unknown as Business;

async function iniciar() {
  vi.resetModules();
  // A verificação em duas etapas do administrador é exigida; aqui ela já está ligada.
  vi.doMock('../auth/twoFactor', async (original) => ({
    ...(await original<typeof import('../auth/twoFactor')>()),
    twoFactorEnabled: async () => true
  }));
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [
    usuario('toninho', 'adm', { role: 'admin', name: 'Toninho' }),
    usuario('cliente', 'a', { name: 'Alexandre' }),
    usuario('atendente', 'z', { staffRole: 'attendant' })
  ]);
  await repositorio.writeCollection<Business>('businesses', [
    loja('adm', 'toninho', 'Delivery das Quebradas'),
    loja('a', 'cliente', 'Açaí do Alexandre')
  ]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [
    { id: 'p', businessId: 'a', name: 'Açaí 300 ml', description: '', category: 'Açaí', price: 15, available: true }
  ] as MenuProduct[]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (token: string, metodo: string, caminho: string, corpo?: unknown) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-session-token': token },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
  };
  return { ...repositorio, chamar, sessao: createSession };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-suporte-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});

afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  vi.doUnmock('../auth/twoFactor');
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

describe('acesso de suporte', () => {
  it('só o administrador entra, e só na conta de dono de loja', async () => {
    const { chamar, sessao } = await iniciar();
    const caminho = (id: string) => `/api/access/admin/users/${id}/support-session`;
    expect((await chamar(sessao('cliente'), 'POST', caminho('toninho'))).status).toBe(403);
    expect((await chamar(sessao('atendente'), 'POST', caminho('cliente'))).status).toBe(403);
    expect((await chamar(sessao('toninho'), 'POST', caminho('atendente'))).status).toBe(400);
    expect((await chamar(sessao('toninho'), 'POST', caminho('toninho'))).status).toBe(400);
  });

  it('o administrador mexe na loja do cliente, mas não em senha, 2FA, privacidade nem administração', async () => {
    const { chamar, sessao, readCollection } = await iniciar();
    const aberto = await chamar(sessao('toninho'), 'POST', '/api/access/admin/users/cliente/support-session');
    expect(aberto.status).toBe(200);
    const token = aberto.corpo.token as string;
    expect(aberto.corpo.user).toMatchObject({ id: 'cliente', businessId: 'a' });
    expect(aberto.corpo.user.password).toBeUndefined();

    const cardapio = await chamar(token, 'GET', '/api/storefront');
    expect(cardapio.corpo.products.map((item: MenuProduct) => item.name)).toEqual(['Açaí 300 ml']);
    const dados = await chamar(token, 'PUT', '/api/businesses/a', { name: 'Açaí do Alexandre Borges' });
    expect(dados.status).toBe(200);
    expect(dados.corpo.business.name).toBe('Açaí do Alexandre Borges');

    for (const [metodo, caminho] of [
      ['POST', '/api/auth/password/change'],
      ['GET', '/api/security/two-factor'],
      ['POST', '/api/privacy/account/export'],
      ['GET', '/api/access/admin/users'],
      ['POST', '/api/access/admin/users/cliente/support-session']
    ]) {
      const resposta = await chamar(token, metodo, caminho, metodo === 'GET' ? undefined : {});
      expect(resposta.status, caminho).toBe(403);
      expect(resposta.corpo.code, caminho).toBe('support_blocked');
    }

    // A loja vê nas Atividades que foi o suporte (e não o dono) que entrou e alterou.
    const atividades = await readCollection<{ action: string; userName: string }>('activity-log');
    expect(atividades.map((item) => item.action)).toContain('support.access');
    expect(atividades.every((item) => item.userName === 'Suporte Delivery das Quebradas (Toninho)')).toBe(true);
  });

  it('o acesso cai quando a pessoa deixa de ser administradora', async () => {
    const { chamar, sessao, mutateCollection } = await iniciar();
    const { token } = (await chamar(sessao('toninho'), 'POST', '/api/access/admin/users/cliente/support-session'))
      .corpo as { token: string };
    expect((await chamar(token, 'GET', '/api/storefront')).status).toBe(200);
    await mutateCollection<User, true>('users', (items) => ({
      items: items.map((item) => (item.id === 'toninho' ? { ...item, role: undefined } : item)),
      result: true
    }));
    expect((await chamar(token, 'GET', '/api/storefront')).status).toBe(401);
  });
});

describe('ponto da loja pelo link do Google Maps', () => {
  it('lê o ponto do link completo e avisa quando o link não tem ponto', async () => {
    const { chamar, sessao } = await iniciar();
    const certo = await chamar(sessao('cliente'), 'POST', '/api/geocoding/map-link', {
      link: 'https://www.google.com/maps/place/Loja/@-22.92,-43.33,17z/data=!3d-22.9137!4d-43.3473'
    });
    expect(certo.corpo).toEqual({ latitude: -22.9137, longitude: -43.3473 });
    const errado = await chamar(sessao('cliente'), 'POST', '/api/geocoding/map-link', {
      link: 'https://example.com/x'
    });
    expect(errado.status).toBe(404);
    expect((await chamar('', 'POST', '/api/geocoding/map-link', { link: '-22.9, -43.3' })).status).toBe(401);
  });
});
