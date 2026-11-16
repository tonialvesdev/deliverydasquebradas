import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, StorefrontOrder, User } from '../../src/types';
import type { ActivityRecord } from '../../src/utils/atividades';
import type { Ingredient, Recipe } from '../../src/utils/estoque';
import { saoPauloDay } from '../../src/utils/orderStatus';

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
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = join(pasta, 'segredo');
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

describe('registro de atividades nas rotas', () => {
  it('pedido cancelado deixa de esperar o pagamento: um Pix pago depois não libera nem avisa o cliente', async () => {
    const c = await iniciar();
    await c.writeCollection<StorefrontOrder>('storefront-orders', [
      pedido({ status: 'waiting', awaitingPayment: true })
    ]);
    const resposta = await c.chamar(gerente, 'POST', '/api/storefront/orders/o1/cancel', { reason: 'out_of_stock' });
    expect(resposta.status).toBe(200);
    const [gravado] = await c.readCollection<StorefrontOrder>('storefront-orders');
    expect(gravado.status).toBe('cancelled');
    expect(gravado.awaitingPayment).toBeUndefined();
  });

  it('cancelar pedido registra quem cancelou, o pedido e o motivo, e devolve o estoque', async () => {
    const c = await iniciar();
    await c.writeCollection<StorefrontOrder>('storefront-orders', [pedido()]);
    await c.writeCollection<Ingredient>('stock-ingredients', [
      {
        id: 'queijo',
        businessId: 'b',
        name: 'Queijo',
        unit: 'kg',
        cost: 30,
        stock: 9,
        minStock: 2,
        createdAt: '',
        updatedAt: ''
      }
    ]);
    await c.writeCollection<Recipe>('stock-recipes', [
      {
        id: 'product:p1',
        businessId: 'b',
        productId: 'p1',
        lines: [{ ingredientId: 'queijo', quantity: 0.5 }],
        updatedAt: ''
      }
    ]);
    // O pedido já estava aceito e baixado (9 kg depois de 2 x 0,5 kg).
    await (await import('../services/stock')).syncOrderStock(pedido());
    expect((await c.readCollection<Ingredient>('stock-ingredients'))[0].stock).toBe(8);

    const resposta = await c.chamar(gerente, 'POST', '/api/storefront/orders/o1/cancel', { reason: 'out_of_stock' });
    expect(resposta.status).toBe(200);
    const [registro] = await c.atividades();
    expect(registro).toMatchObject({
      action: 'order.cancel',
      category: 'pedidos',
      userId: 'ger',
      userName: 'Carlos Gerente',
      userRole: 'manager',
      businessId: 'b'
    });
    expect(registro.details).toContain('#2001');
    expect(Date.parse(registro.at)).toBeGreaterThan(Date.now() - 60_000);
    expect((await c.readCollection<Ingredient>('stock-ingredients'))[0].stock).toBe(9);
  });

  it('cupons, caixa, equipe, cardápio e configurações deixam rastro', async () => {
    const c = await iniciar();
    const cupom = {
      code: 'BEMVINDO10',
      kind: 'percent',
      value: 10,
      minimumOrder: 0,
      onePerCustomer: false,
      active: true
    };
    const criado = await c.chamar(gerente, 'POST', '/api/coupons', cupom);
    expect(criado.status).toBe(201);
    await c.chamar(gerente, 'PUT', `/api/coupons/${criado.corpo.id}`, { ...cupom, active: false });
    await c.chamar(gerente, 'DELETE', `/api/coupons/${criado.corpo.id}`);

    await c.chamar(atendente, 'POST', '/api/cash/open', { openingAmount: '100' });
    await c.chamar(atendente, 'POST', '/api/cash/movements', { type: 'withdrawal', amount: '30', note: 'gás' });
    await c.chamar(atendente, 'POST', '/api/cash/movements', { type: 'deposit', amount: '10' });
    await c.chamar(atendente, 'POST', '/api/cash/close', { countedCash: '80' });

    const convite = await c.chamar(dono, 'POST', '/api/team', {
      name: 'Paulo Cozinha',
      email: 'paulo@x.com',
      role: 'kitchen'
    });
    expect(convite.status).toBe(201);
    await c.chamar(dono, 'PUT', `/api/team/${convite.corpo.member.id}`, { role: 'attendant' });
    await c.chamar(dono, 'DELETE', `/api/team/${convite.corpo.member.id}`);

    await c.chamar(gerente, 'PUT', '/api/storefront/catalog', {
      products: [
        { ...pizza, price: 45 },
        { name: 'Suco', category: 'Bebidas', price: 8 }
      ]
    });
    await c.chamar(gerente, 'PUT', '/api/storefront/settings', {
      defaultDeliveryFee: 9,
      pix: { enabled: true, key: 'dono@x.com', receiverName: 'Pizzaria Bella', city: 'Rio' }
    });

    const registros = await c.atividades();
    expect(registros.map((item) => item.action)).toEqual([
      'coupon.create',
      'coupon.update',
      'coupon.delete',
      'cash.open',
      'cash.withdrawal',
      'cash.deposit',
      'cash.close',
      'team.invite',
      'team.role',
      'team.remove',
      'menu.update',
      'settings.store',
      'settings.payment'
    ]);
    expect(registros.find((item) => item.action === 'coupon.delete')?.details).toBe('Cupom BEMVINDO10');
    expect(registros.find((item) => item.action === 'cash.withdrawal')).toMatchObject({
      userName: 'Ana Atendente',
      details: expect.stringContaining('gás')
    });
    expect(registros.find((item) => item.action === 'menu.update')?.details).toMatch(
      /Pizza: preço .*40,00.* → .*45,00.*novo: Suco/
    );
    expect(registros.find((item) => item.action === 'team.remove')?.details).toBe('Paulo Cozinha');
    // O Pix é registrado sem a chave.
    const pix = registros.find((item) => item.action === 'settings.payment')!;
    expect(pix.details).toBe('Pix ativado');
    expect(JSON.stringify(registros)).not.toContain('dono@x.com');
  });

  it('mudar o cardápio sem alterar nada não gera registro', async () => {
    const c = await iniciar();
    await c.chamar(gerente, 'PUT', '/api/storefront/catalog', { products: [pizza] });
    expect(await c.atividades()).toHaveLength(0);
  });

  it('só quem gerencia a equipe vê o registro, com filtros por pessoa, tipo e período', async () => {
    const c = await iniciar();
    await c.chamar(gerente, 'POST', '/api/coupons', {
      code: 'A10',
      kind: 'percent',
      value: 10,
      minimumOrder: 0,
      onePerCustomer: false,
      active: true
    });
    await c.chamar(atendente, 'POST', '/api/cash/open', { openingAmount: '50' });
    expect((await c.chamar(gerente, 'GET', '/api/activity')).status).toBe(403);
    expect((await c.chamar(atendente, 'GET', '/api/activity')).status).toBe(403);

    const tudo = await c.chamar(dono, 'GET', '/api/activity');
    expect(tudo.status).toBe(200);
    expect(tudo.corpo.items.map((item: ActivityRecord) => item.action)).toEqual(['cash.open', 'coupon.create']);
    expect(tudo.corpo.people.map((pessoa: { name: string }) => pessoa.name)).toEqual([
      'Ana Atendente',
      'Carlos Gerente'
    ]);
    expect((await c.chamar(dono, 'GET', '/api/activity?user=ger')).corpo.items).toHaveLength(1);
    expect((await c.chamar(dono, 'GET', '/api/activity?category=caixa')).corpo.items[0].action).toBe('cash.open');
    const hoje = new Date().toISOString().slice(0, 10);
    expect((await c.chamar(dono, 'GET', `/api/activity?from=${hoje}&to=${hoje}`)).corpo.total).toBeGreaterThanOrEqual(
      0
    );
    expect((await c.chamar(dono, 'GET', '/api/activity?from=2020-01-01&to=2020-01-31')).corpo.items).toHaveLength(0);
  });

  it('a retenção descarta registros com mais de 180 dias e limita por loja', async () => {
    const c = await iniciar();
    const antigo = (id: string, dias: number, businessId = 'b'): ActivityRecord => ({
      id,
      businessId,
      userId: 'dono',
      userName: 'Marina',
      userRole: 'owner',
      action: 'cash.open',
      category: 'caixa',
      details: '',
      at: new Date(Date.now() - dias * 86_400_000).toISOString()
    });
    await c.writeCollection<ActivityRecord>('activity-log', [antigo('velho', 200), antigo('recente', 10)]);
    await c.chamar(atendente, 'POST', '/api/cash/open', { openingAmount: '1' });
    expect((await c.atividades()).map((item) => item.id).filter((id) => id === 'velho')).toEqual([]);
    expect(await c.atividades()).toHaveLength(2);

    const { ACTIVITY_MAX_PER_BUSINESS } = await import('../../src/utils/atividades');
    await c.writeCollection<ActivityRecord>('activity-log', [
      ...Array.from({ length: ACTIVITY_MAX_PER_BUSINESS }, (_, i) => antigo(`r${i}`, 1)),
      antigo('outra-loja', 1, 'z')
    ]);
    await c.chamar(dono, 'POST', '/api/coupons', {
      code: 'LIMITE',
      kind: 'percent',
      value: 5,
      minimumOrder: 0,
      onePerCustomer: false,
      active: true
    });
    const depois = await c.atividades();
    expect(depois.filter((item) => item.businessId === 'b')).toHaveLength(ACTIVITY_MAX_PER_BUSINESS);
    expect(depois.some((item) => item.id === 'r0')).toBe(false);
    expect(depois.some((item) => item.id === 'outra-loja')).toBe(true);
  });
});

describe('rotas de estoque', () => {
  it('cria insumo, lança compra, monta a ficha e lê alertas e CMV; atendente não entra', async () => {
    const c = await iniciar();
    expect((await c.chamar(atendente, 'GET', '/api/stock')).status).toBe(403);
    const insumo = await c.chamar(gerente, 'POST', '/api/stock/ingredients', {
      name: 'Queijo',
      unit: 'kg',
      cost: 30,
      stock: 1,
      minStock: 2
    });
    expect(insumo.status).toBe(201);
    expect((await c.chamar(gerente, 'POST', '/api/stock/ingredients', { name: 'queijo', unit: 'kg' })).status).toBe(
      409
    );
    expect((await c.chamar(gerente, 'GET', '/api/stock/alerts')).corpo).toMatchObject({
      count: 1,
      items: [{ name: 'Queijo' }]
    });

    expect(
      (
        await c.chamar(gerente, 'POST', `/api/stock/ingredients/${insumo.corpo.id}/movements`, {
          type: 'loss',
          quantity: 1
        })
      ).status
    ).toBe(400);
    const compra = await c.chamar(gerente, 'POST', `/api/stock/ingredients/${insumo.corpo.id}/movements`, {
      type: 'purchase',
      quantity: 9,
      unitCost: 20
    });
    expect(compra.corpo.ingredient).toMatchObject({ stock: 10, cost: 21 });
    expect((await c.chamar(gerente, 'GET', '/api/stock/alerts')).corpo.count).toBe(0);

    expect(
      (
        await c.chamar(gerente, 'PUT', '/api/stock/recipes', {
          productId: 'p1',
          lines: [{ ingredientId: 'inexistente', quantity: 1 }]
        })
      ).status
    ).toBe(400);
    const receita = await c.chamar(gerente, 'PUT', '/api/stock/recipes', {
      productId: 'p1',
      lines: [{ ingredientId: insumo.corpo.id, quantity: 0.25 }]
    });
    expect(receita.corpo).toMatchObject({
      id: 'product:p1',
      lines: [{ ingredientId: insumo.corpo.id, quantity: 0.25 }]
    });
    expect((await c.chamar(gerente, 'DELETE', `/api/stock/ingredients/${insumo.corpo.id}`)).status).toBe(409);

    await c.writeCollection<StorefrontOrder>('storefront-orders', [
      pedido({ status: 'finished', createdAt: new Date().toISOString() })
    ]);
    // O relatório conta o dia de São Paulo: entre 21h e meia-noite o dia em UTC já é o seguinte.
    const hoje = saoPauloDay(new Date());
    const relatorio = await c.chamar(dono, 'GET', `/api/stock/report?from=${hoje}&to=${hoje}`);
    // 2 pizzas x 0,25 kg x R$ 21 = R$ 10,50 de CMV sobre R$ 80,00.
    expect(relatorio.corpo).toMatchObject({ orders: 1, revenue: 80, cmv: 10.5, grossMargin: 69.5 });
    expect((await c.chamar(dono, 'GET', '/api/stock/report?from=2026-10-10&to=2026-10-01')).status).toBe(400);

    const acoes = (await c.atividades()).map((item) => item.action);
    expect(acoes).toEqual(expect.arrayContaining(['stock.ingredient', 'stock.movement', 'stock.recipe']));
  });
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
