import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Business,
  Customer,
  MenuProduct,
  Order,
  StorefrontOrder,
  StorefrontSettings,
  User
} from '../../src/types';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;
let esperarEfeitos: (() => Promise<unknown>) | undefined;

const HORA = 3_600_000;
const loja = { id: 'b', userId: 'dono', name: 'Pizzaria', city: 'Rio', state: 'RJ' } as Business;
const dono = { id: 'dono', name: 'Dona', email: 'd@x.com', businessId: 'b', password: 'x' } as User;
const ajustes = {
  id: 'b',
  businessId: 'b',
  slug: 'loja-b',
  enabled: true,
  acceptingOrders: true,
  deliveryEnabled: true,
  pickupEnabled: true,
  defaultDeliveryFee: 6,
  minimumOrder: 0,
  estimatedDeliveryMinutes: 50,
  estimatedPickupMinutes: 25,
  updatedAt: '2026-01-01T00:00:00.000Z'
} as StorefrontSettings;
const pizza = {
  id: 'pizza',
  businessId: 'b',
  name: 'Pizza',
  description: '',
  category: 'Pizzas',
  price: 40,
  available: true
} as MenuProduct;
const pedido = {
  customerName: 'Ana',
  customerPhone: '5521988887777',
  fulfillment: 'pickup',
  payment: 'cash',
  items: [{ productId: 'pizza', quantity: 2 }]
};

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [ajustes]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [pizza]);
  const rotas = await import('./storefront');
  esperarEfeitos = (await import('../services/orderEffects')).settleOrderEffects;
  const pedidos = () => repositorio.readCollection<StorefrontOrder>('storefront-orders');
  /** Como o banco fica se o servidor cair logo depois de gravar: pedido marcado e nenhuma etapa feita. */
  const quedaLogoDepoisDeGravar = async (criadoHaMs: number) => {
    const criado = await rotas.createStorefrontOrder((await rotas.resolvePublicStore('loja-b'))!, pedido);
    if ('error' in criado) throw new Error(criado.error);
    await esperarEfeitos?.();
    await repositorio.writeCollection<Customer>('customers', []);
    await repositorio.writeCollection<Order>('orders', []);
    const createdAt = new Date(Date.now() - criadoHaMs).toISOString();
    await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
      { ...criado.order, createdAt, effectsPending: true }
    ]);
    return criado.order;
  };
  return { repositorio, rotas, pedidos, quedaLogoDepoisDeGravar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-etapas-pedido-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await esperarEfeitos?.();
  esperarEfeitos = undefined;
  fechar?.();
  fechar = undefined;
  vi.doUnmock('../services/orderEffects');
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('etapas depois de gravar o pedido', () => {
  it('no caminho normal, terminam na hora e a marca não fica no pedido', async () => {
    const { rotas, pedidos } = await iniciar();
    const criado = await rotas.createStorefrontOrder((await rotas.resolvePublicStore('loja-b'))!, pedido);
    expect(criado).toMatchObject({ created: true });
    expect('order' in criado && criado.order.effectsPending).toBeFalsy();
    expect((await pedidos())[0].effectsPending).toBeFalsy();
  });

  it('servidor caiu depois de gravar: a próxima verificação conclui o que faltou', async () => {
    const { rotas, repositorio, pedidos, quedaLogoDepoisDeGravar } = await iniciar();
    await quedaLogoDepoisDeGravar(rotas.EFFECTS_RETRY_AFTER_MS + 1_000);
    await rotas.retryPendingOrderEffects();
    expect((await pedidos())[0].effectsPending).toBeFalsy();
    expect((await repositorio.readCollection<Customer>('customers'))[0]).toMatchObject({
      totalOrders: 1,
      totalSpent: 80
    });
    expect(await repositorio.readCollection<Order>('orders')).toHaveLength(1);
  });

  it('refazer as etapas não conta o pedido duas vezes', async () => {
    const { rotas, repositorio, pedidos, quedaLogoDepoisDeGravar } = await iniciar();
    const pedidoGravado = await quedaLogoDepoisDeGravar(rotas.EFFECTS_RETRY_AFTER_MS + 1_000);
    await rotas.retryPendingOrderEffects();
    // Cai de novo depois de refazer, antes de tirar a marca.
    await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
      { ...(await pedidos())[0], effectsPending: true }
    ]);
    await rotas.retryPendingOrderEffects();
    expect((await pedidos()).map((item) => item.id)).toEqual([pedidoGravado.id]);
    expect((await repositorio.readCollection<Customer>('customers'))[0].totalOrders).toBe(1);
    expect(await repositorio.readCollection<Order>('orders')).toHaveLength(1);
  });

  it('pedido recém-criado fica de fora: a criação pode ainda estar em andamento', async () => {
    const { rotas, repositorio, pedidos, quedaLogoDepoisDeGravar } = await iniciar();
    await quedaLogoDepoisDeGravar(1_000);
    await rotas.retryPendingOrderEffects();
    expect((await pedidos())[0].effectsPending).toBe(true);
    expect(await repositorio.readCollection<Customer>('customers')).toHaveLength(0);
  });

  it('depois de 24 horas para de tentar e registra o erro', async () => {
    const { rotas, repositorio, pedidos, quedaLogoDepoisDeGravar } = await iniciar();
    await quedaLogoDepoisDeGravar(25 * HORA);
    await rotas.retryPendingOrderEffects();
    expect((await pedidos())[0].effectsPending).toBeFalsy();
    expect(await repositorio.readCollection<Customer>('customers')).toHaveLength(0);
    await expect
      .poll(async () => JSON.stringify(await repositorio.readCollection('error-reports')))
      .toContain('não terminaram em 24 horas');
  });

  it('falha nas etapas não diz ao cliente que o pedido deu errado, e a marca fica para tentar de novo', async () => {
    vi.resetModules();
    vi.doMock('../services/orderEffects', () => ({
      applyOrderEffects: async () => {
        throw new Error('falha simulada');
      },
      settleOrderEffects: async () => undefined
    }));
    const { rotas, pedidos } = await iniciar();
    const criado = await rotas.createStorefrontOrder((await rotas.resolvePublicStore('loja-b'))!, pedido);
    expect(criado).toMatchObject({ created: true });
    expect((await pedidos())[0].effectsPending).toBe(true);
  });
});
