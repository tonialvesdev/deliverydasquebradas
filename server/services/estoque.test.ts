import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, StorefrontOrder } from '../../src/types';
import type { Ingredient, Recipe, StockMovement } from '../../src/utils/estoque';

const originalDataDir = process.env.DELIVERYDQ_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return {
    ...repositorio,
    estoque: await import('./stock'),
    pedidos: await import('../routes/storefront'),
    util: await import('../../src/utils/estoque'),
    efeitos: await import('./orderEffects')
  };
}

const loja = { id: 'b', userId: 'u', name: 'Pizzaria Bella' } as Business;
const produto = {
  id: 'p1',
  businessId: 'b',
  name: 'Pizza',
  description: '',
  category: 'Pizzas',
  price: 40,
  available: true,
  optionGroups: [
    { id: 'g', name: 'Borda', min: 0, max: 1, pricing: 'sum', options: [{ id: 'o1', name: 'Catupiry', price: 5 }] }
  ]
} as MenuProduct;
const semFicha = {
  id: 'p2',
  businessId: 'b',
  name: 'Refrigerante',
  description: '',
  category: 'Bebidas',
  price: 8,
  available: true
} as MenuProduct;
const insumo = (id: string, parcial: Partial<Ingredient>): Ingredient => ({
  id,
  businessId: 'b',
  name: id,
  unit: 'kg',
  cost: 10,
  stock: 10,
  minStock: 0,
  createdAt: '',
  updatedAt: '',
  ...parcial
});
const ficha = (id: string, productId: string, lines: Recipe['lines'], optionId?: string): Recipe => ({
  id,
  businessId: 'b',
  productId,
  optionId,
  lines,
  updatedAt: ''
});
const pedido = (parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id: 'o1',
  publicToken: 't1',
  businessId: 'b',
  orderNumber: 2001,
  customerName: 'Ana',
  customerPhone: '(21) 98888-1111',
  fulfillment: 'pickup',
  items: [
    {
      productId: 'p1',
      name: 'Pizza',
      quantity: 2,
      unitPrice: 45,
      total: 90,
      options: [{ groupId: 'g', group: 'Borda', optionId: 'o1', name: 'Catupiry', price: 5 }]
    }
  ],
  subtotal: 90,
  deliveryFee: 0,
  total: 90,
  payment: 'pix',
  status: 'waiting',
  createdAt: '2026-10-20T15:00:00.000Z',
  updatedAt: '2026-10-20T15:00:00.000Z',
  ...parcial
});

async function preparar(c: Awaited<ReturnType<typeof carregar>>, ordem: StorefrontOrder = pedido()) {
  await c.writeCollection<Business>('businesses', [loja]);
  await c.writeCollection<MenuProduct>('menu-products', [produto, semFicha]);
  await c.writeCollection<Ingredient>('stock-ingredients', [
    insumo('queijo', { cost: 30, stock: 10, minStock: 2 }),
    insumo('massa', { unit: 'un', cost: 2, stock: 20, minStock: 5 })
  ]);
  await c.writeCollection<Recipe>('stock-recipes', [
    ficha('product:p1', 'p1', [
      { ingredientId: 'queijo', quantity: 0.2 },
      { ingredientId: 'massa', quantity: 1 }
    ]),
    ficha('option:p1:o1', 'p1', [{ ingredientId: 'queijo', quantity: 0.05 }], 'o1')
  ]);
  await c.writeCollection<StorefrontOrder>('storefront-orders', [ordem]);
}

const estoqueAtual = async (c: Awaited<ReturnType<typeof carregar>>) =>
  Object.fromEntries((await c.readCollection<Ingredient>('stock-ingredients')).map((item) => [item.id, item.stock]));

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-estoque-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
  else process.env.DELIVERYDQ_DATA_DIR = originalDataDir;
});

describe('baixa de estoque pelos pedidos', () => {
  it('só baixa quando o pedido é aceito e nunca duas vezes, mesmo reenviando o status', async () => {
    const c = await carregar();
    await preparar(c);
    // Aguardando aceite: nada sai do estoque.
    await c.estoque.syncOrderStock(pedido());
    expect(await estoqueAtual(c)).toEqual({ queijo: 10, massa: 20 });

    // Aceito: 2 pizzas x (0,2 + 0,05 da borda) = 0,5 kg de queijo e 2 massas.
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    expect(await estoqueAtual(c)).toEqual({ queijo: 9.5, massa: 18 });

    // Reenvio do mesmo status e etapas seguintes: continua baixado uma vez só.
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    await c.pedidos.changeOrderStatus(loja, 'o1', 'delivery');
    await c.pedidos.changeOrderStatus(loja, 'o1', 'finished');
    await Promise.all([
      c.estoque.syncOrderStock(pedido({ status: 'finished' })),
      c.estoque.syncOrderStock(pedido({ status: 'finished' }))
    ]);
    expect(await estoqueAtual(c)).toEqual({ queijo: 9.5, massa: 18 });

    const movimentos = await c.readCollection<StockMovement>('stock-movements');
    expect(movimentos).toHaveLength(2);
    expect(movimentos.every((item) => item.type === 'sale' && item.orderId === 'o1' && item.orderNumber === 2001)).toBe(
      true
    );
  });

  it('devolve ao cancelar, não devolve duas vezes e baixa de novo se o pedido for reaberto', async () => {
    const c = await carregar();
    await preparar(c);
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    await c.pedidos.changeOrderStatus(loja, 'o1', 'cancelled');
    expect(await estoqueAtual(c)).toEqual({ queijo: 10, massa: 20 });
    await c.pedidos.changeOrderStatus(loja, 'o1', 'cancelled');
    expect(await estoqueAtual(c)).toEqual({ queijo: 10, massa: 20 });

    const devolucoes = (await c.readCollection<StockMovement>('stock-movements')).filter(
      (item) => item.type === 'return'
    );
    expect(devolucoes.map((item) => item.quantity).sort()).toEqual([0.5, 2]);
    expect(devolucoes.every((item) => item.reason === 'Pedido cancelado')).toBe(true);

    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    expect(await estoqueAtual(c)).toEqual({ queijo: 9.5, massa: 18 });
  });

  it('cancelar um pedido que nunca foi aceito não mexe no estoque', async () => {
    const c = await carregar();
    await preparar(c);
    await c.pedidos.changeOrderStatus(loja, 'o1', 'cancelled');
    expect(await estoqueAtual(c)).toEqual({ queijo: 10, massa: 20 });
    expect(await c.readCollection('stock-movements')).toHaveLength(0);
  });

  it('acerta só a diferença quando o pedido aceito é editado', async () => {
    const c = await carregar();
    await preparar(c);
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    const um = pedido({ status: 'preparing', items: [{ ...pedido().items[0], quantity: 1, total: 45 }] });
    await c.estoque.syncOrderStock(um);
    expect(await estoqueAtual(c)).toEqual({ queijo: 9.75, massa: 19 });
  });

  it('pedido sem ficha técnica não gera movimentação', async () => {
    const c = await carregar();
    await preparar(
      c,
      pedido({ items: [{ productId: 'p2', name: 'Refrigerante', quantity: 3, unitPrice: 8, total: 24 }] })
    );
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    expect(await estoqueAtual(c)).toEqual({ queijo: 10, massa: 20 });
    expect(await c.readCollection('stock-movements')).toHaveLength(0);
  });
});

describe('movimentações manuais', () => {
  it('compra recalcula o custo médio, perda tira do estoque e ajuste aceita sinal', async () => {
    const c = await carregar();
    await preparar(c);
    const compra = await c.estoque.recordManualMovement('b', 'queijo', {
      type: 'purchase',
      quantity: 10,
      unitCost: 20,
      by: 'Dono'
    });
    // 10 kg a R$ 30 + 10 kg a R$ 20 = custo médio de R$ 25.
    expect(compra?.ingredient).toMatchObject({ stock: 20, cost: 25 });
    expect(
      (await c.estoque.recordManualMovement('b', 'queijo', { type: 'loss', quantity: 1.5, reason: 'vencido' }))
        ?.ingredient.stock
    ).toBe(18.5);
    expect(
      (await c.estoque.recordManualMovement('b', 'queijo', { type: 'adjustment', quantity: -0.5, reason: 'contagem' }))
        ?.ingredient.stock
    ).toBe(18);
    expect(await c.estoque.recordManualMovement('b', 'nao-existe', { type: 'loss', quantity: 1 })).toBeNull();
    expect(
      (await c.readCollection<StockMovement>('stock-movements')).map((item) => [item.type, item.quantity])
    ).toEqual([
      ['purchase', 10],
      ['loss', -1.5],
      ['adjustment', -0.5]
    ]);
  });
});

describe('custo, margem e CMV', () => {
  const ingredientes = [insumo('queijo', { cost: 30 }), insumo('massa', { unit: 'un', cost: 2 })];
  const fichas = [
    ficha('product:p1', 'p1', [
      { ingredientId: 'queijo', quantity: 0.2 },
      { ingredientId: 'massa', quantity: 1 }
    ]),
    ficha('option:p1:o1', 'p1', [{ ingredientId: 'queijo', quantity: 0.05 }], 'o1')
  ];

  it('calcula o custo pela ficha técnica e a margem em R$ e em %', async () => {
    const { util } = await carregar();
    const [pizza, refri] = util.productCosts([produto, semFicha], fichas, ingredientes);
    expect(pizza).toMatchObject({ hasRecipe: true, cost: 8, margin: 32, marginPercent: 80 });
    expect(refri).toMatchObject({ hasRecipe: false, cost: 0 });
    expect(util.marginOf(50, 20)).toEqual({ margin: 30, percent: 60 });
    expect(util.marginOf(0, 0)).toEqual({ margin: 0, percent: 0 });
  });

  it('relatório do período: faturamento, CMV, margem bruta e produtos sem ficha', async () => {
    const { util } = await carregar();
    const pizzas = pedido({ id: 'a', status: 'finished', total: 90 });
    const refri = pedido({
      id: 'b',
      status: 'finished',
      total: 24,
      items: [{ productId: 'p2', name: 'Refrigerante', quantity: 3, unitPrice: 8, total: 24 }]
    });
    const cancelado = pedido({ id: 'c', status: 'cancelled', total: 500 });
    const foraDoPeriodo = pedido({ id: 'd', status: 'finished', total: 70, createdAt: '2026-09-01T15:00:00.000Z' });
    const relatorio = util.cmvReport(
      [pizzas, refri, cancelado, foraDoPeriodo],
      fichas,
      ingredientes,
      '2026-10-01',
      '2026-10-31'
    );
    // 2 pizzas com borda: 2 x (0,2 + 0,05) x 30 + 2 x 2 = 19.
    expect(relatorio).toMatchObject({ orders: 2, revenue: 114, cmv: 19, grossMargin: 95, grossMarginPercent: 83.3 });
    expect(relatorio.withoutRecipe).toEqual([{ productId: 'p2', name: 'Refrigerante', quantity: 3, revenue: 24 }]);
    expect(relatorio.coveragePercent).toBe(78.9);
  });
});

describe('alertas', () => {
  it('estoque no mínimo ou abaixo dele é baixo; sem mínimo não alerta', async () => {
    const { util } = await carregar();
    expect(util.isLowStock({ stock: 2, minStock: 2 })).toBe(true);
    expect(util.isLowStock({ stock: 5, minStock: 2 })).toBe(false);
    expect(util.isLowStock({ stock: 0, minStock: 0 })).toBe(false);
  });
});
