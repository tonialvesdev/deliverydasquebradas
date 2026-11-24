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
  ({ id, userId, name, city: 'Rio', createdAt: '2026-01-01T00:00:00.000Z' }) as Business;
const produto = (id: string, businessId: string, name: string) =>
  ({ id, businessId, name, description: '', category: 'Pizzas', price: 10, available: true }) as MenuProduct;

async function iniciar(limite = 1) {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [
    usuario('dono', 'a', { storeLimit: limite }),
    usuario('outro', 'x'),
    usuario('func', 'a', { teamRole: 'attendant' })
  ]);
  await repositorio.writeCollection<Business>('businesses', [
    loja('a', 'dono', 'Loja A'),
    loja('x', 'outro', 'Loja de Outro Dono')
  ]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [
    produto('pa', 'a', 'Pizza da A'),
    produto('px', 'x', 'Pizza Sigilosa do Outro')
  ]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (quem: string, metodo: string, caminho: string, corpo?: unknown, loja = '') => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'x-session-token': createSession(quem),
        ...(loja ? { 'x-store-id': loja } : {})
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
  };
  return { ...repositorio, chamar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-lojas-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = join(pasta, 'segredo');
});

afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

describe('várias lojas na mesma conta', () => {
  it('sem liberação do administrador, a conta fica com uma loja só', async () => {
    const { chamar } = await iniciar(1);
    const lista = await chamar('dono', 'GET', '/api/stores');
    expect(lista.corpo).toMatchObject({ limit: 1, activeId: 'a', canSwitch: true });
    const nova = await chamar('dono', 'POST', '/api/stores', { name: 'Loja B' });
    expect(nova.status).toBe(403);
    expect(nova.corpo.code).toBe('store_limit');
  });

  it('com a liberação, cria a loja e abre ela só no aparelho que pediu', async () => {
    const { chamar } = await iniciar(2);
    const nova = await chamar('dono', 'POST', '/api/stores', { name: 'Loja B', city: 'Niterói' });
    expect(nova.status).toBe(201);
    const b = nova.corpo.id as string;
    // Passou do limite: não cria a terceira.
    expect((await chamar('dono', 'POST', '/api/stores', { name: 'Loja C' })).status).toBe(403);

    const cardapioB = await chamar('dono', 'GET', '/api/storefront', undefined, b);
    expect(cardapioB.status).toBe(200);
    expect(cardapioB.corpo.products).toEqual([]);
    // Sem o cabeçalho, continua na loja principal.
    const cardapioA = await chamar('dono', 'GET', '/api/storefront');
    expect(cardapioA.corpo.products.map((item: MenuProduct) => item.name)).toEqual(['Pizza da A']);
    expect((await chamar('dono', 'GET', '/api/stores', undefined, b)).corpo.activeId).toBe(b);
  });

  it('não abre loja de outro dono nem deixa funcionário trocar de loja', async () => {
    const { chamar } = await iniciar(3);
    // Loja de outro dono: o cabeçalho é ignorado e vale a loja do próprio usuário.
    const invasao = await chamar('dono', 'GET', '/api/storefront', undefined, 'x');
    expect(JSON.stringify(invasao.corpo)).not.toContain('Sigilosa');
    expect(invasao.corpo.products.map((item: MenuProduct) => item.name)).toEqual(['Pizza da A']);
    // Funcionário não cria loja nem vê a lista.
    expect((await chamar('func', 'POST', '/api/stores', { name: 'Minha' })).status).toBe(403);
    expect((await chamar('func', 'GET', '/api/stores')).corpo.canSwitch).toBe(false);
  });
});
