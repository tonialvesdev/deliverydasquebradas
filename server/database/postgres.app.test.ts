import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { closePglite, connectRepositoryToPglite, resetPglite, TEST_DATABASE_URL } from './testing';

/**
 * Teste de fumaça do servidor inteiro no modo Postgres (PGlite por trás): login da
 * demonstração, pedido lançado e lido de volta, cópia de segurança pelo painel,
 * download e restauração do arquivo baixado — tudo por HTTP, como o navegador faz.
 */

const ENV = [
  'DATABASE_URL',
  'DELIVERYDQ_DATA_DIR',
  'HABILITAR_DEMO',
  'SESSION_SECRET',
  'DELIVERYDQ_SESSION_SECRET_FILE'
] as const;
const saved = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
let pasta: string;
let server: Server;
let base: string;
let fechar: () => Promise<void>;

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-pg-app-'));
  Object.assign(process.env, {
    DATABASE_URL: TEST_DATABASE_URL,
    DELIVERYDQ_DATA_DIR: join(pasta, 'dados'),
    HABILITAR_DEMO: '1',
    SESSION_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123456789',
    DELIVERYDQ_SESSION_SECRET_FILE: join(pasta, 'session-secret')
  });
  await resetPglite();
  vi.resetModules();
  const repository = await import('./repository');
  await connectRepositoryToPglite();
  fechar = repository.closeDatabases;
  await repository.prepareDatabase();
  const { createApp, initializeApplication } = await import('../app');
  await initializeApplication();
  await new Promise<void>((resolve) => {
    server = createApp().listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000); // criar o Postgres em memória leva alguns segundos, mais com os testes rodando em paralelo

afterAll(async () => {
  if (server) {
    // O fetch mantém conexões abertas (keep-alive): sem fechá-las, o close não termina.
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await fechar?.();
  await closePglite();
  rmSync(pasta, { recursive: true, force: true });
  for (const name of ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
}, 60_000);

async function api<T>(
  path: string,
  token: string | undefined,
  init: RequestInit = {}
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {
    ...(token ? { 'x-session-token': token } : {}),
    ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {})
  };
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }
  });
  return { status: response.status, body: (await response.json()) as T };
}

describe('servidor no modo Postgres', () => {
  it('login, pedido, leitura, cópia, download e restauração', async () => {
    const login = await api<{ token: string }>('/api/auth/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ email: 'demo@deliverydq.ai', password: 'deliverydq2026' })
    });
    expect(login.status).toBe(200);
    const token = login.body.token;

    const pedido = {
      customerName: 'Cliente Postgres',
      fulfillment: 'pickup',
      items: [{ name: 'Pizza teste', quantity: 2, unitPrice: 30 }],
      paymentLabel: 'Pix'
    };
    const criado = await api<{ id: string; total: number }>('/api/storefront/orders', token, {
      method: 'POST',
      body: JSON.stringify(pedido)
    });
    expect(criado.status).toBe(201);
    expect(criado.body.total).toBe(60);

    const pedidos = await api<{ id: string; customerName: string }[]>('/api/storefront/orders', token);
    expect(pedidos.status).toBe(200);
    expect(pedidos.body.map((item) => item.id)).toContain(criado.body.id);

    const copia = await api<{ backup: { name: string; kind: string } }>('/api/backup', token, { method: 'POST' });
    expect(copia.status).toBe(201);
    expect(copia.body.backup).toMatchObject({ kind: 'manual', name: expect.stringMatching(/^manual-.*\.json\.gz$/) });
    const lista = await api<{ backups: { name: string }[] }>('/api/backup', token);
    expect(lista.body.backups.map((item) => item.name)).toContain(copia.body.backup.name);

    const download = await fetch(`${base}/api/backup/download`, { headers: { 'x-session-token': token } });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toMatch(/deliverydq-backup-\d{4}-\d{2}-\d{2}\.json\.gz/);
    const arquivo = Buffer.from(await download.arrayBuffer());
    expect(gunzipSync(arquivo).toString('utf8')).toContain('Cliente Postgres');

    // Um pedido depois da cópia some ao restaurar o arquivo baixado.
    const depois = await api<{ id: string }>('/api/storefront/orders', token, {
      method: 'POST',
      body: JSON.stringify({ ...pedido, customerName: 'Depois da cópia' })
    });
    expect(depois.status).toBe(201);
    const restaurado = await api<{ records: number; collections: number; safetyBackup: string }>(
      '/api/backup/restore/upload',
      token,
      { method: 'POST', body: arquivo, headers: { 'content-type': 'application/octet-stream' } }
    );
    expect(restaurado.status).toBe(200);
    expect(restaurado.body.records).toBeGreaterThan(0);
    expect(restaurado.body.safetyBackup).toMatch(/^antes-de-restaurar-.*\.json\.gz$/);

    const final = await api<{ id: string }[]>('/api/storefront/orders', token);
    const ids = final.body.map((item) => item.id);
    expect(ids).toContain(criado.body.id);
    expect(ids).not.toContain(depois.body.id);

    // Nenhum arquivo de banco SQLite foi criado: os dados estão no Postgres.
    expect(readdirSync(join(pasta, 'dados'))).not.toContain('deliverydq.db');
  }, 60_000);
});
