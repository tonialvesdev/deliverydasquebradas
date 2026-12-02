import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, StorefrontOrder, User } from '../../src/types';
import type { ActivityRecord } from '../../src/utils/atividades';

// Cada teste sobe o app inteiro; com a suíte toda rodando em paralelo o padrão de 5 s pode não bastar.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const loja = { id: 'b', userId: 'dono', name: 'Pizzaria Bella' } as Business;
const dono: User = {
  id: 'dono',
  name: 'Marina Dona',
  email: 'dono@x.com',
  businessId: 'b',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
};
const gerente: User = {
  id: 'ger',
  name: 'Carlos Gerente',
  email: 'ger@x.com',
  businessId: 'b',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x',
  teamRole: 'manager'
};
const atendente: User = {
  id: 'ate',
  name: 'Ana Atendente',
  email: 'ate@x.com',
  businessId: 'b',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x',
  teamRole: 'attendant'
};
const pizza = {
  id: 'p1',
  businessId: 'b',
  name: 'Pizza',
  description: '',
  category: 'Pizzas',
  price: 40,
  available: true
} as MenuProduct;
const pedido = (parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id: 'o1',
  publicToken: 't1',
  businessId: 'b',
  orderNumber: 2001,
  customerName: 'Ana',
  customerPhone: '(21) 98888-1111',
  fulfillment: 'pickup',
  items: [{ productId: 'p1', name: 'Pizza', quantity: 2, unitPrice: 40, total: 80 }],
  subtotal: 80,
  deliveryFee: 0,
  total: 80,
  payment: 'pix',
  status: 'preparing',
  createdAt: '2026-10-20T15:00:00.000Z',
  updatedAt: '2026-10-20T15:00:00.000Z',
  ...parcial
});

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono, gerente, atendente]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [pizza]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (usuario: User, metodo: string, caminho: string, corpo?: unknown) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-session-token': createSession(usuario.id) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const texto = await resposta.text();
    return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
  };
  const atividades = () => repositorio.readCollection<ActivityRecord>('activity-log');
  return { ...repositorio, chamar, atividades };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-gestao-'));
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

describe('relatório de entregadores', () => {
  it('o período é contado em dias de Brasília, qualquer que seja o fuso do servidor', async () => {
    const c = await iniciar();
    await c.writeCollection('couriers', [
      { id: 'e1', businessId: 'b', name: 'João', active: true, paymentPerDelivery: 5, createdAt: '', updatedAt: '' }
    ]);
    const entrega = (id: string, createdAt: string) =>
      pedido({ id, fulfillment: 'delivery', deliveryFee: 6, status: 'finished', courierId: 'e1', createdAt });
    await c.writeCollection<StorefrontOrder>('storefront-orders', [
      // 22:30 do dia 20 em Brasília (já é dia 21 em UTC).
      entrega('noite', '2026-10-21T01:30:00.000Z'),
      // 00:30 do dia 21 em Brasília.
      entrega('madrugada', '2026-10-21T03:30:00.000Z')
    ]);
    const dia20 = await c.chamar(dono, 'GET', '/api/couriers/report?from=2026-10-20&to=2026-10-20');
    expect(dia20.status).toBe(200);
    expect(dia20.corpo.rows).toEqual([expect.objectContaining({ courierId: 'e1', deliveries: 1, payout: 5 })]);
    const dia21 = await c.chamar(dono, 'GET', '/api/couriers/report?from=2026-10-21&to=2026-10-21');
    expect(dia21.corpo.rows).toEqual([expect.objectContaining({ deliveries: 1 })]);
    const doisDias = await c.chamar(dono, 'GET', '/api/couriers/report?from=2026-10-20&to=2026-10-21');
    expect(doisDias.corpo.rows).toEqual([expect.objectContaining({ deliveries: 2, payout: 10 })]);
    expect((await c.chamar(dono, 'GET', '/api/couriers/report?from=2026-10-21&to=2026-10-20')).status).toBe(400);
  });
});
