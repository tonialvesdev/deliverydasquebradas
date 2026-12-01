import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, User } from '../../src/types';

/** Ataques achados no teste de invasão (pentest) de 2026-11: cada um precisa continuar fechado. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
const fetchOriginal = globalThis.fetch;
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const dono: User = {
  id: 'dono',
  name: 'Marina',
  email: 'marina@exemplo.com',
  businessId: 'b1',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
};

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [{ id: 'b1', userId: 'dono', name: 'Loja' } as Business]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  return async (metodo: string, caminho: string, corpo?: unknown, sessao: string | null = createSession(dono.id)) => {
    const resposta = await fetchOriginal(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(sessao ? { 'x-session-token': sessao } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: (await resposta.json().catch(() => null)) as Record<string, unknown> };
  };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-seguranca-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
  delete process.env.DELIVERYDQ_COMPUTADOR_LOCAL;
});
afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

describe('cópias de segurança', () => {
  it('num servidor de produção, "este computador" não libera o banco de todas as lojas', async () => {
    // Proxy que não repassa o IP do visitante: a requisição da internet chega como 127.0.0.1.
    process.env.NODE_ENV = 'production';
    const chamar = await iniciar();
    expect((await chamar('GET', '/api/backup')).status).toBe(403);
    expect((await chamar('GET', '/api/backup/download')).status).toBe(403);
  });

  it('no app desktop e no launcher (DELIVERYDQ_COMPUTADOR_LOCAL=1) o dono usa as cópias', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DELIVERYDQ_COMPUTADOR_LOCAL = '1';
    const chamar = await iniciar();
    expect((await chamar('GET', '/api/backup')).status).toBe(200);
  });
});

describe('administrador', () => {
  it('cadastrar-se com um e-mail de ADMIN_EMAILS não dá acesso de administrador', async () => {
    process.env.ADMIN_EMAILS = 'chefe@deliverydq.test';
    const chamar = await iniciar();
    const cadastro = await chamar(
      'POST',
      '/api/auth/register',
      { name: 'Intruso', email: 'chefe@deliverydq.test', password: 'senha-forte-123', businessName: 'Loja falsa' },
      null
    );
    expect(cadastro.status).toBe(201);
    expect((cadastro.corpo.user as User).role).toBeUndefined();
    const lista = await chamar('GET', '/api/access/admin/users', undefined, String(cadastro.corpo.token));
    expect(lista.status).toBe(403);
  });
});

describe('cotação de entrega do cardápio', () => {
  it('limita endereços novos por visitante, para não esgotar o mapa de todas as lojas', async () => {
    const chamar = await iniciar();
    const { writeCollection } = await import('../database/repository');
    await writeCollection('storefront-settings', [{ id: 'b1', businessId: 'b1', enabled: true, slug: 'loja' }]);
    await writeCollection('storefront-delivery', [
      { id: 'd1', businessId: 'b1', zones: [{ id: 'z', active: true, name: 'Tudo', fee: 5, radiusKm: 999 }] }
    ]);
    vi.stubGlobal('fetch', async (entrada: string | URL | Request, init?: RequestInit) => {
      const url = String(entrada instanceof Request ? entrada.url : entrada);
      if (url.includes('nominatim')) return new Response('[]', { headers: { 'content-type': 'application/json' } });
      return fetchOriginal(entrada, init);
    });
    const status: number[] = [];
    for (let numero = 1; numero <= 14; numero++) {
      const resposta = await chamar(
        'POST',
        '/api/storefront/public/loja/quote',
        {
          fulfillment: 'delivery',
          subtotal: 50,
          address: {
            cep: '22021001',
            street: 'Rua A',
            number: String(numero),
            neighborhood: 'C',
            city: 'Rio',
            state: 'RJ'
          }
        },
        null
      );
      status.push(resposta.status);
    }
    vi.unstubAllGlobals();
    expect(status.slice(0, 12)).not.toContain(429);
    expect(status.slice(12)).toEqual([429, 429]);
  });
});
