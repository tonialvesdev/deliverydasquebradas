import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Business,
  Customer,
  MenuProduct,
  Order,
  StorefrontDelivery,
  StorefrontOrder,
  StorefrontSettings,
  User
} from '../../src/types';

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;
let esperarEfeitos: (() => Promise<unknown>) | undefined;

const dono: User = {
  id: 'dono',
  name: 'Marina Dona',
  email: 'dono@x.com',
  businessId: 'b',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
};
const loja = { id: 'b', userId: 'dono', name: 'Pizzaria Bella', city: 'Rio', state: 'RJ' } as Business;
const outraLoja = { id: 'c', userId: 'dono', name: 'Outra Loja', city: 'Rio', state: 'RJ' } as Business;
const ajustes = (businessId: string, extra: Partial<StorefrontSettings> = {}): StorefrontSettings => ({
  id: businessId,
  businessId,
  slug: `loja-${businessId}`,
  enabled: true,
  acceptingOrders: true,
  deliveryEnabled: true,
  pickupEnabled: true,
  defaultDeliveryFee: 6,
  minimumOrder: 0,
  estimatedDeliveryMinutes: 50,
  estimatedPickupMinutes: 25,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra
});
const pizza = (businessId: string, extra: Partial<MenuProduct> = {}) =>
  ({
    id: `pizza-${businessId}`,
    businessId,
    name: 'Pizza',
    description: '',
    category: 'Pizzas',
    price: 40,
    available: true,
    ...extra
  }) as MenuProduct;
const areaDeEntrega = (businessId: string): StorefrontDelivery =>
  ({
    id: businessId,
    businessId,
    address: null,
    zones: [{ id: 'z1', name: 'Centro', active: true, fee: 7.5, radiusKm: 50, center: [-22.9, -43.2] }]
  }) as unknown as StorefrontDelivery;

const pedidoBalcao = (extra: Record<string, unknown> = {}) => ({
  customerName: 'Ana',
  customerPhone: '5521988887777',
  fulfillment: 'pickup',
  payment: 'cash',
  items: [{ productId: 'pizza-b', quantity: 2 }],
  ...extra
});

async function iniciar() {
  vi.resetModules();
  // O mapa é um serviço externo: aqui o endereço sempre cai no centro da área de entrega.
  vi.doMock('../services/geocoding', async (original) => ({
    ...(await original<typeof import('../services/geocoding')>()),
    geocodeAddress: async () => ({ latitude: -22.9, longitude: -43.2 })
  }));
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja, outraLoja]);
  await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [ajustes('b'), ajustes('c')]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [pizza('b'), pizza('c', { price: 55 })]);
  await repositorio.writeCollection<StorefrontDelivery>('storefront-delivery', [areaDeEntrega('b')]);
  const rotas = await import('./storefront');
  esperarEfeitos = (await import('../services/orderEffects')).settleOrderEffects;
  const lojaResolvida = async (businessId = 'b') => (await rotas.resolvePublicStore(`loja-${businessId}`))!;
  const pedidos = () => repositorio.readCollection<StorefrontOrder>('storefront-orders');
  return { repositorio, rotas, lojaResolvida, pedidos };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-criar-pedido-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await esperarEfeitos?.();
  esperarEfeitos = undefined;
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  vi.doUnmock('../services/geocoding');
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('cashback em pausa', () => {
  it('com saldo e a loja com cashback ligado, ninguém usa nem ganha crédito', async () => {
    const { repositorio, rotas, lojaResolvida, pedidos } = await iniciar();
    await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [
      ajustes('b', { cashbackEnabled: true, cashbackPercent: 10 })
    ]);
    const agora = Date.now();
    await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
      {
        id: 'antigo',
        publicToken: 'antigo',
        businessId: 'b',
        orderNumber: 2001,
        customerName: 'Ana',
        customerPhone: '5521988887777',
        fulfillment: 'pickup',
        items: [],
        subtotal: 100,
        deliveryFee: 0,
        total: 100,
        payment: 'cash',
        status: 'finished',
        cashbackEarned: 10,
        cashbackEarnedAt: new Date(agora - 86_400_000).toISOString(),
        cashbackExpiresAt: new Date(agora + 86_400_000).toISOString(),
        createdAt: new Date(agora - 86_400_000).toISOString(),
        updatedAt: new Date(agora - 86_400_000).toISOString()
      } as StorefrontOrder
    ]);
    const store = await lojaResolvida();
    expect(store.settings.cashbackEnabled).toBe(false);
    const resultado = await rotas.createStorefrontOrder(store, pedidoBalcao({ useCashback: true }));
    if ('error' in resultado) throw new Error(resultado.error);
    expect(resultado.order.cashbackUsed).toBeUndefined();
    expect(resultado.order.total).toBe(80);
    await rotas.changeOrderStatus(store.business, resultado.order.id, 'finished');
    const gravado = (await pedidos()).find((item) => item.id === resultado.order.id);
    expect(gravado?.status).toBe('finished');
    expect(gravado?.cashbackEarned).toBeUndefined();
  });
});

describe('criação do pedido', () => {
  it('preço, taxa e total saem da loja, mesmo que quem chama mande outros valores', async () => {
    const { rotas, lojaResolvida } = await iniciar();
    const resultado = await rotas.createStorefrontOrder(await lojaResolvida(), {
      ...pedidoBalcao({ fulfillment: 'delivery' }),
      address: {
        cep: '20000000',
        street: 'Rua A',
        number: '10',
        neighborhood: 'Centro',
        city: 'Rio',
        state: 'RJ'
      },
      items: [{ productId: 'pizza-b', quantity: 2, unitPrice: 0.01, total: 0.02 }],
      subtotal: 0.02,
      deliveryFee: 0,
      total: 0.02
    } as never);
    expect(resultado).toMatchObject({
      created: true,
      order: { subtotal: 80, deliveryFee: 7.5, total: 87.5, zoneId: 'z1', items: [{ unitPrice: 40, total: 80 }] }
    });
  });

  it('registra o canal e atualiza o cliente e os indicadores', async () => {
    const { rotas, repositorio, lojaResolvida } = await iniciar();
    const resultado = await rotas.createStorefrontOrder(await lojaResolvida(), pedidoBalcao(), {
      source: 'whatsapp',
      externalId: 'rascunho-1'
    });
    expect(resultado).toMatchObject({ created: true, order: { source: 'whatsapp', externalId: 'rascunho-1' } });
    const [cliente] = await repositorio.readCollection<Customer>('customers');
    expect(cliente).toMatchObject({ totalOrders: 1, totalSpent: 80 });
    const [analise] = await repositorio.readCollection<Order>('orders');
    expect(analise).toMatchObject({ channel: 'WhatsApp', total: 80 });
  });

  it('grava o Instagram/Facebook de onde o cliente veio só no cardápio e só com o Pixel no plano', async () => {
    const { rotas, lojaResolvida } = await iniciar();
    const loja = await lojaResolvida();
    const instagram = await rotas.createStorefrontOrder(
      loja,
      pedidoBalcao({ origin: { network: 'instagram', ad: true } })
    );
    expect(instagram).toMatchObject({ order: { source: 'site', socialOrigin: 'instagram', socialAd: true } });
    const invalida = await rotas.createStorefrontOrder(loja, pedidoBalcao({ origin: { network: 'tiktok' } }));
    if ('error' in invalida) throw new Error(invalida.error);
    expect(invalida.order.socialOrigin).toBeUndefined();
    const whatsapp = await rotas.createStorefrontOrder(loja, pedidoBalcao({ origin: { network: 'facebook' } }), {
      source: 'whatsapp'
    });
    if ('error' in whatsapp) throw new Error(whatsapp.error);
    expect(whatsapp.order.socialOrigin).toBeUndefined();
    // Cobrança ligada e o teste grátis sem o Pixel: a origem não é gravada.
    process.env.COBRAR_PLANOS = '1';
    try {
      const semPixel = await rotas.createStorefrontOrder(loja, pedidoBalcao({ origin: { network: 'facebook' } }));
      if ('error' in semPixel) throw new Error(semPixel.error);
      expect(semPixel.order.socialOrigin).toBeUndefined();
    } finally {
      delete process.env.COBRAR_PLANOS;
    }
  });

  it('pedido recusado devolve o motivo e não grava nada', async () => {
    const { rotas, lojaResolvida, pedidos } = await iniciar();
    const loja = await lojaResolvida();
    await expect(rotas.createStorefrontOrder(loja, pedidoBalcao({ items: [] }))).resolves.toMatchObject({
      status: 400
    });
    await expect(
      rotas.createStorefrontOrder(loja, pedidoBalcao({ items: [{ productId: 'nao-existe', quantity: 1 }] }))
    ).resolves.toMatchObject({ status: 400 });
    await expect(rotas.createStorefrontOrder(loja, pedidoBalcao({ customerPhone: '123' }))).resolves.toMatchObject({
      status: 400
    });
    await expect(rotas.createStorefrontOrder(loja, pedidoBalcao({ changeFor: 10 }))).resolves.toMatchObject({
      status: 422
    });
    await expect(
      rotas.createStorefrontOrder({ ...loja, settings: { ...loja.settings, acceptingOrders: false } }, pedidoBalcao())
    ).resolves.toMatchObject({ status: 409 });
    await expect(
      rotas.createStorefrontOrder({ ...loja, settings: { ...loja.settings, enabled: false } }, pedidoBalcao())
    ).resolves.toMatchObject({ status: 404 });
    expect(await pedidos()).toHaveLength(0);
  });
});

describe('pedido repetido', () => {
  it('a mesma operação devolve o mesmo pedido, sem criar outro nem contar de novo para o cliente', async () => {
    const { rotas, repositorio, lojaResolvida, pedidos } = await iniciar();
    const loja = await lojaResolvida();
    const primeiro = await rotas.createStorefrontOrder(loja, pedidoBalcao(), { externalId: 'rascunho-1' });
    const segundo = await rotas.createStorefrontOrder(loja, pedidoBalcao(), { externalId: 'rascunho-1' });
    expect(primeiro).toMatchObject({ created: true });
    expect(segundo).toMatchObject({ created: false });
    if ('error' in primeiro || 'error' in segundo) throw new Error('não deveria recusar');
    expect(segundo.order.id).toBe(primeiro.order.id);
    expect(await pedidos()).toHaveLength(1);
    expect((await repositorio.readCollection<Customer>('customers'))[0].totalOrders).toBe(1);
    expect(await repositorio.readCollection<Order>('orders')).toHaveLength(1);
  });

  it('duas repetições ao mesmo tempo criam um pedido só', async () => {
    const { rotas, lojaResolvida, pedidos } = await iniciar();
    const loja = await lojaResolvida();
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => rotas.createStorefrontOrder(loja, pedidoBalcao(), { externalId: 'rascunho-1' }))
    );
    expect(resultados.filter((item) => 'created' in item && item.created)).toHaveLength(1);
    expect(await pedidos()).toHaveLength(1);
  });

  it('a repetição recebe o pedido existente mesmo com a loja já fechada ou o item esgotado', async () => {
    const { rotas, repositorio, lojaResolvida, pedidos } = await iniciar();
    const loja = await lojaResolvida();
    await rotas.createStorefrontOrder(loja, pedidoBalcao(), { externalId: 'rascunho-1' });
    await repositorio.writeCollection<MenuProduct>('menu-products', [pizza('b', { soldOut: true })]);
    const fechada = { ...loja, settings: { ...loja.settings, acceptingOrders: false } };
    await expect(
      rotas.createStorefrontOrder(fechada, pedidoBalcao(), { externalId: 'rascunho-1' })
    ).resolves.toMatchObject({ created: false });
    expect(await pedidos()).toHaveLength(1);
  });

  it('operações diferentes são pedidos diferentes, com a numeração da loja', async () => {
    const { rotas, lojaResolvida, pedidos } = await iniciar();
    const loja = await lojaResolvida();
    await rotas.createStorefrontOrder(loja, pedidoBalcao(), { externalId: 'rascunho-1' });
    await rotas.createStorefrontOrder(loja, pedidoBalcao(), { externalId: 'rascunho-2' });
    expect((await pedidos()).map((pedido) => pedido.orderNumber)).toEqual([2001, 2002]);
  });

  it('o mesmo identificador em outra loja não devolve o pedido da primeira', async () => {
    const { rotas, lojaResolvida, pedidos } = await iniciar();
    const primeira = await rotas.createStorefrontOrder(await lojaResolvida('b'), pedidoBalcao(), {
      externalId: 'rascunho-1'
    });
    const segunda = await rotas.createStorefrontOrder(
      await lojaResolvida('c'),
      pedidoBalcao({ items: [{ productId: 'pizza-c', quantity: 1 }] }),
      { externalId: 'rascunho-1' }
    );
    expect(primeira).toMatchObject({ created: true, order: { businessId: 'b' } });
    expect(segunda).toMatchObject({ created: true, order: { businessId: 'c', total: 55 } });
    expect(await pedidos()).toHaveLength(2);
  });
});

describe('rota pública do cardápio', () => {
  it('canal e identificador vindos do navegador são ignorados', async () => {
    const { pedidos } = await iniciar();
    const { createApp } = await import('../app');
    servidor = createApp().listen(0);
    await new Promise((resolve) => servidor!.once('listening', resolve));
    const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/storefront/public/loja-b/orders`;
    const enviar = () =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pedidoBalcao({ source: 'whatsapp', externalId: 'forjado' }))
      });
    expect((await enviar()).status).toBe(201);
    expect((await enviar()).status).toBe(201);
    const gravados = await pedidos();
    expect(gravados).toHaveLength(2);
    expect(gravados.every((pedido) => pedido.source === 'site' && pedido.externalId === undefined)).toBe(true);
  });

  it('continua respondendo a recusa com o status e a mensagem de antes', async () => {
    await iniciar();
    const { createApp } = await import('../app');
    servidor = createApp().listen(0);
    await new Promise((resolve) => servidor!.once('listening', resolve));
    const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/storefront/public`;
    const enviar = (slug: string, corpo: unknown) =>
      fetch(`${base}/${slug}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo)
      });
    const semLoja = await enviar('nao-existe', pedidoBalcao());
    expect(semLoja.status).toBe(404);
    const semItens = await enviar('loja-b', pedidoBalcao({ items: [] }));
    expect(semItens.status).toBe(400);
    expect(await semItens.json()).toEqual({ message: 'Revise os itens do carrinho.' });
  });
});

describe('marco de pedidos', () => {
  it('conta só os pedidos que valem, e só a loja de quem pediu', async () => {
    const { repositorio } = await iniciar();
    const pedido = (id: string, businessId: string, status: string) => ({ id, businessId, status });
    await repositorio.writeCollection('storefront-orders', [
      ...Array.from({ length: 100 }, (_, indice) => pedido(`p${indice}`, 'b', 'finished')),
      pedido('cancelado', 'b', 'cancelled'),
      pedido('de-outra-loja', 'c', 'finished')
    ]);
    await repositorio.writeCollection<User>('users', [dono]);
    const { createApp } = await import('../app');
    const { createSession } = await import('../auth/session');
    servidor = createApp().listen(0);
    await new Promise((resolve) => servidor!.once('listening', resolve));
    const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/storefront/milestone`;
    expect((await fetch(url)).status).toBe(401);
    const resposta = await fetch(url, { headers: { 'x-session-token': createSession(dono.id) } });
    expect(await resposta.json()).toEqual({ orders: 100, milestone: 100 });
  });
});

describe('Pix online desligado no sistema (até o gateway ficar pronto)', () => {
  it('com a chave cadastrada, o cardápio não oferece o QR Code e o pedido em Pix não sai como online', async () => {
    process.env.PIX_ONLINE_ATIVO = '0';
    const { repositorio, rotas, lojaResolvida } = await iniciar();
    await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [
      ajustes('b', {
        pix: { enabled: true, key: '21988887777', keyType: 'phone', receiverName: 'Pizzaria', city: 'Rio' }
      })
    ]);
    const store = await lojaResolvida();
    expect(store.settings.pix?.enabled).toBe(false);
    // A chave continua guardada: quando o Pix online for ligado, vale sozinha.
    expect(store.settings.pix?.key).toBe('21988887777');
    const resultado = await rotas.createStorefrontOrder(store, pedidoBalcao({ payment: 'pix' }));
    if ('error' in resultado) throw new Error(resultado.error);
    expect(resultado.order.pixOnline).toBeUndefined();
    expect(resultado.order.awaitingPayment).toBeUndefined();

    process.env.PIX_ONLINE_ATIVO = '1';
    expect((await lojaResolvida()).settings.pix?.enabled).toBe(true);
  });
});

describe('acompanhamento do pedido', () => {
  it('acha o pedido pelo token nas consultas seguidas e não acha depois de apagado', async () => {
    const { rotas, repositorio, lojaResolvida } = await iniciar();
    const resultado = await rotas.createStorefrontOrder(await lojaResolvida(), pedidoBalcao());
    const token = (resultado as { order: StorefrontOrder }).order.publicToken!;
    const { createApp } = await import('../app');
    servidor = createApp().listen(0);
    await new Promise((resolve) => servidor!.once('listening', resolve));
    const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/storefront/public/orders/`;
    for (let vez = 0; vez < 2; vez++) {
      const resposta = await fetch(base + token);
      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toMatchObject({ customerName: 'Ana', storeSlug: 'loja-b' });
    }
    expect((await fetch(base + 'token-que-nao-existe')).status).toBe(404);
    await esperarEfeitos?.();
    await repositorio.writeCollection<StorefrontOrder>('storefront-orders', []);
    expect((await fetch(base + token)).status).toBe(404);
  });
});

describe('linha do tempo do pedido', () => {
  it('cada mudança de etapa fica gravada com a hora, na ordem', async () => {
    const { rotas, lojaResolvida, pedidos } = await iniciar();
    const store = await lojaResolvida();
    const resultado = await rotas.createStorefrontOrder(store, pedidoBalcao());
    if ('error' in resultado) throw new Error(resultado.error);
    await rotas.changeOrderStatus(store.business, resultado.order.id, 'preparing');
    await rotas.changeOrderStatus(store.business, resultado.order.id, 'preparing');
    await rotas.changeOrderStatus(store.business, resultado.order.id, 'delivery');
    await rotas.changeOrderStatus(store.business, resultado.order.id, 'finished');
    const gravado = (await pedidos()).find((item) => item.id === resultado.order.id)!;
    expect(gravado.statusHistory?.map((step) => step.status)).toEqual(['preparing', 'delivery', 'finished']);
    expect(gravado.statusHistory?.every((step) => Number.isFinite(Date.parse(step.at)))).toBe(true);
    expect(gravado.statusHistory?.[0].at).toBe(gravado.acceptedAt);
  });
});
