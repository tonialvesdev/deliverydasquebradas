import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, Courier, StorefrontOrder, User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const TOKEN = 'token-do-entregador-com-mais-de-20';
const loja = { id: 'b1', userId: 'dono', name: 'Pizzaria' } as Business;
const entregador = { id: 'c1', businessId: 'b1', name: 'Leandro Silva', active: true, accessToken: TOKEN } as Courier;
const pedido = (id: string, parcial: Partial<StorefrontOrder>) =>
  ({
    id,
    publicToken: `pub-${id}`,
    businessId: 'b1',
    orderNumber: 100,
    customerName: 'Ana',
    customerPhone: '21988887777',
    fulfillment: 'delivery',
    items: [],
    subtotal: 10,
    deliveryFee: 0,
    total: 10,
    payment: 'cash',
    status: 'preparing',
    courierId: 'c1',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...parcial
  }) as StorefrontOrder;

async function iniciar(pedidos: StorefrontOrder[]) {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [{ id: 'dono', businessId: 'b1' } as User]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<Courier>('couriers', [entregador]);
  await repositorio.writeCollection<StorefrontOrder>('storefront-orders', pedidos);
  const { createApp } = await import('../app');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
  };
  return { ...repositorio, chamar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-entregador-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

const posicao = { latitude: -22.9, longitude: -43.2, accuracy: 12 };

describe('posição do entregador', () => {
  it('sem pedido em rota, a posição não é guardada', async () => {
    const c = await iniciar([pedido('o1', { status: 'preparing' })]);
    const resposta = await c.chamar('POST', `/api/couriers/public/${TOKEN}/location`, posicao);
    expect(resposta.corpo).toEqual({ sharing: false });
    expect(await c.readCollection('courier-locations')).toEqual([]);
  });

  it('em rota: o cliente do pedido vê; ao entregar o último, a posição é apagada', async () => {
    const c = await iniciar([pedido('o1', { status: 'delivery' }), pedido('o2', { status: 'preparing' })]);
    expect((await c.chamar('POST', `/api/couriers/public/${TOKEN}/location`, posicao)).corpo).toEqual({
      sharing: true
    });
    const guardadas = await c.readCollection<{ latitude: number }>('courier-locations');
    expect(guardadas).toHaveLength(1);

    const emRota = await c.chamar('GET', '/api/storefront/public/orders/pub-o1');
    expect(emRota.corpo.courierLocation).toMatchObject({ latitude: -22.9, longitude: -43.2 });
    // O pedido que ainda está na loja não vê a posição.
    expect((await c.chamar('GET', '/api/storefront/public/orders/pub-o2')).corpo.courierLocation).toBeUndefined();

    expect((await c.chamar('POST', `/api/couriers/public/${TOKEN}/orders/o1`, { action: 'delivered' })).status).toBe(
      200
    );
    expect(await c.readCollection('courier-locations')).toEqual([]);
    expect((await c.chamar('GET', '/api/storefront/public/orders/pub-o1')).corpo.courierLocation).toBeUndefined();
  });

  it('posição inválida ou link errado são recusados', async () => {
    const c = await iniciar([pedido('o1', { status: 'delivery' })]);
    expect(
      (await c.chamar('POST', `/api/couriers/public/${TOKEN}/location`, { latitude: 'x', longitude: 1 })).status
    ).toBe(400);
    expect((await c.chamar('POST', '/api/couriers/public/link-que-nao-existe-1234567/location', posicao)).status).toBe(
      404
    );
  });
});
