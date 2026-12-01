import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformSale } from '../../../src/utils/canalDeVenda';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StorefrontOrder } from '../../../src/types';
import type { IfoodEvent, IfoodOrderDetails } from './api';

/*
 * Integração com o iFood sem credencial real: o fetch é simulado por um "iFood de mentira"
 * que responde como a Merchant API (formatos da documentação oficial).
 */

const ENV_KEYS = [
  'DELIVERYDQ_DATA_DIR',
  'SESSION_SECRET',
  'IFOOD_CLIENT_ID',
  'IFOOD_CLIENT_SECRET',
  'IFOOD_POLLING',
  'COBRAR_PLANOS',
  'IFOOD_COMANDA'
] as const;
const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
let pasta: string;
/** Cada carregamento abre a própria conexão com o banco: todas precisam fechar (no Windows o arquivo não sai aberto). */
const fechar: (() => void)[] = [];

const BUSINESS = {
  id: 'b1',
  userId: 'u1',
  name: 'Pizzaria do Teste',
  segment: 'pizzaria',
  city: 'São Paulo',
  state: 'SP',
  description: '',
  averageTicket: 0,
  monthlyRevenue: 0,
  monthlyOrders: 0,
  monthlyAdsInvestment: 0,
  mainSalesChannel: '',
  secondarySalesChannels: [],
  instagram: '',
  whatsapp: '',
  website: '',
  goal: '',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};
const PRODUCTS = [
  {
    id: 'p-calabresa',
    businessId: 'b1',
    name: 'Pizza Calabresa',
    description: '',
    category: 'Pizzas',
    price: 49.9,
    cost: 0,
    active: true,
    available: true,
    salesVolume: 0,
    createdAt: '2026-01-01T00:00:00Z'
  }
];

/** Pedido de exemplo no formato do GET /order/v1.0/orders/{id} da documentação. */
function ifoodOrder(overrides: Partial<IfoodOrderDetails> = {}): IfoodOrderDetails {
  return {
    id: 'ifood-order-1',
    displayId: '4821',
    orderType: 'DELIVERY',
    orderTiming: 'IMMEDIATE',
    salesChannel: 'IFOOD',
    createdAt: new Date().toISOString(),
    merchant: { id: 'm1', name: 'Pizzaria do Teste' },
    customer: {
      id: 'c1',
      name: 'Joana Lima',
      phone: { number: '0800 705 0500', localizer: '12345678' },
      ordersCountOnMerchant: 3
    },
    items: [
      {
        index: 1,
        id: 'i1',
        name: 'Pizza Calabresa',
        externalCode: '',
        quantity: 2,
        unitPrice: 49.9,
        optionsPrice: 16,
        totalPrice: 115.8,
        observations: 'Sem cebola',
        options: [{ id: 'o1', name: 'Borda de catupiry', quantity: 2, unitPrice: 8, price: 16 }]
      },
      { index: 2, id: 'i2', name: 'Guaraná 2L (iFood)', quantity: 1, unitPrice: 12, totalPrice: 12 }
    ],
    total: { subTotal: 127.8, deliveryFee: 7.99, benefits: 10, orderAmount: 125.79, additionalFees: 0 },
    payments: {
      prepaid: 125.79,
      pending: 0,
      methods: [
        { value: 125.79, currency: 'BRL', method: 'CREDIT', type: 'ONLINE', prepaid: true, card: { brand: 'VISA' } }
      ]
    },
    delivery: {
      mode: 'DEFAULT',
      deliveredBy: 'IFOOD',
      deliveryDateTime: new Date().toISOString(),
      observations: 'Interfone quebrado',
      pickupCode: '7788',
      deliveryAddress: {
        streetName: 'Rua das Flores',
        streetNumber: '120',
        neighborhood: 'Centro',
        complement: 'Apto 12',
        reference: 'Perto da padaria',
        postalCode: '01001-000',
        city: 'São Paulo',
        state: 'SP',
        country: 'BR',
        formattedAddress: 'Rua das Flores, 120',
        coordinates: { latitude: -23.55, longitude: -46.63 }
      }
    },
    ...overrides
  };
}

const evento = (code: string, orderId = 'ifood-order-1', extra: Partial<IfoodEvent> = {}): IfoodEvent => ({
  id: `ev-${code}-${orderId}-${Math.random().toString(36).slice(2, 8)}`,
  code,
  fullCode: undefined,
  orderId,
  merchantId: 'm1',
  createdAt: new Date().toISOString(),
  ...extra
});

type Call = { method: string; path: string; body: string; headers: Record<string, string> };

/** iFood de mentira: guarda as chamadas e responde conforme o estado. */
function fakeIfood() {
  const state = {
    calls: [] as Call[],
    events: [] as IfoodEvent[],
    orders: new Map<string, IfoodOrderDetails>(),
    acked: [] as string[],
    /** Pedidos gravados no momento de cada acknowledgment (para provar que o ack veio depois). */
    ordersAtAck: [] as number[],
    detailsFailures: 0,
    pollingUnauthorized: 0,
    networkDown: false,
    tokenCount: 0,
    refreshCount: 0,
    readCollection: undefined as undefined | ((name: string) => Promise<unknown[]>)
  };
  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' }
    });
  const handler = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    if (state.networkDown) throw new TypeError('fetch failed');
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const body = typeof init.body === 'string' ? init.body : '';
    state.calls.push({ method, path: url.pathname, body, headers: (init.headers ?? {}) as Record<string, string> });
    const path = url.pathname;
    if (path === '/authentication/v1.0/oauth/userCode')
      return json(200, {
        userCode: 'ABCD-EFGH',
        authorizationCodeVerifier: 'verificador-secreto',
        verificationUrl: 'https://portal.ifood.com.br/apps/code',
        verificationUrlComplete: 'https://portal.ifood.com.br/apps/code?c=ABCD-EFGH',
        expiresIn: 600
      });
    if (path === '/authentication/v1.0/oauth/token') {
      const form = new URLSearchParams(body);
      if (form.get('grantType') === 'refresh_token') {
        state.refreshCount++;
        return json(200, {
          accessToken: `token-renovado-${state.refreshCount}`,
          refreshToken: `refresh-${state.refreshCount}`,
          type: 'bearer',
          expiresIn: 10800
        });
      }
      state.tokenCount++;
      return form.get('authorizationCode') === 'AUTH-OK'
        ? json(200, { accessToken: 'token-inicial', refreshToken: 'refresh-inicial', type: 'bearer', expiresIn: 10800 })
        : json(401, { error: { message: 'invalid code' } });
    }
    if (path === '/merchant/v1.0/merchants')
      return json(200, [{ id: 'm1', name: 'Pizzaria do Teste', corporateName: 'Pizzaria LTDA' }]);
    if (path === '/events/v1.0/events:polling') {
      if (state.pollingUnauthorized > 0) {
        state.pollingUnauthorized--;
        return json(401, { message: 'token expired' });
      }
      return state.events.length ? json(200, state.events) : new Response(null, { status: 204 });
    }
    if (path === '/events/v1.0/events/acknowledgment') {
      const ids = (JSON.parse(body) as { id: string }[]).map((item) => item.id);
      state.ordersAtAck.push(((await state.readCollection?.('storefront-orders')) ?? []).length);
      state.acked.push(...ids);
      state.events = state.events.filter((event) => !ids.includes(event.id));
      return new Response(null, { status: 202 });
    }
    const order = path.match(/^\/order\/v1\.0\/orders\/([^/]+)$/);
    if (order) {
      if (state.detailsFailures > 0) {
        state.detailsFailures--;
        return json(500, { message: 'erro interno' });
      }
      const details = state.orders.get(decodeURIComponent(order[1]));
      return details ? json(200, details) : json(404, { message: 'not found' });
    }
    if (/\/cancellationReasons$/.test(path))
      return json(200, [
        { cancelCodeId: '503', description: 'Item indisponível' },
        { cancelCodeId: '509', description: 'Dificuldades internas do restaurante' }
      ]);
    if (/\/order\/v1\.0\/(orders|disputes)\/[^/]+\/[A-Za-z]+$/.test(path) && method === 'POST')
      return new Response(null, { status: 202 });
    return json(404, { message: `rota não simulada: ${method} ${path}` });
  });
  return { state, handler };
}

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../../database/repository');
  fechar.push(repositorio.closeDatabases);
  const service = await import('./service');
  const storefront = await import('../../routes/storefront');
  const fake = fakeIfood();
  fake.state.readCollection = (name) => repositorio.readCollection(name);
  vi.stubGlobal('fetch', fake.handler);
  await repositorio.writeCollection('businesses', [BUSINESS]);
  await repositorio.writeCollection('users', [{ id: 'u1', businessId: 'b1', name: 'Dono', email: 'dono@teste.com' }]);
  await repositorio.writeCollection('menu-products', PRODUCTS);
  return { ...repositorio, ...service, ...storefront, fake };
}

type Loaded = Awaited<ReturnType<typeof carregar>>;

async function vincular(ctx: Loaded) {
  expect(await ctx.startIfoodLink('b1')).toEqual({ ok: true });
  expect(await ctx.finishIfoodLink('b1', 'AUTH-OK')).toEqual({ ok: true });
}

const pedidos = async (ctx: Loaded) => ctx.readCollection<StorefrontOrder>('storefront-orders');
const chamadas = (ctx: Loaded, pattern: RegExp) => ctx.fake.state.calls.filter((call) => pattern.test(call.path));

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-ifood-'));
  process.env.DELIVERYDQ_DATA_DIR = join(pasta, 'dados');
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.IFOOD_CLIENT_ID = 'client-id-teste';
  process.env.IFOOD_CLIENT_SECRET = 'client-secret-teste';
  delete process.env.IFOOD_POLLING;
  delete process.env.COBRAR_PLANOS;
  // A maior parte destes testes é do modo comanda (quadro do PDV); o modo só CRM tem o próprio bloco.
  process.env.IFOOD_COMANDA = '1';
});

afterEach(async () => {
  // As sincronizações com o iFood rodam em segundo plano: espera terminarem antes de fechar o banco.
  await new Promise((resolve) => setTimeout(resolve, 30));
  fechar.splice(0).forEach((close) => close());
  vi.unstubAllGlobals();
  rmSync(pasta, { recursive: true, force: true });
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

describe('vínculo da loja (aplicativo distribuído)', () => {
  it('troca o código de autorização pelo token e guarda tudo criptografado', async () => {
    const ctx = await carregar();
    await vincular(ctx);
    const status = await ctx.ifoodStatus('b1');
    expect(status).toMatchObject({
      status: 'connected',
      merchantId: 'm1',
      merchantName: 'Pizzaria do Teste',
      serverReady: true
    });
    const bruto = JSON.stringify(await ctx.readCollection('ifood-connections'));
    expect(bruto).not.toContain('token-inicial');
    expect(bruto).not.toContain('refresh-inicial');
    expect(bruto).not.toContain('verificador-secreto');
    const troca = chamadas(ctx, /oauth\/token$/)[0];
    expect(new URLSearchParams(troca.body).get('grantType')).toBe('authorization_code');
    expect(new URLSearchParams(troca.body).get('authorizationCodeVerifier')).toBe('verificador-secreto');
  });

  it('código de autorização recusado não vincula', async () => {
    const ctx = await carregar();
    await ctx.startIfoodLink('b1');
    expect(await ctx.finishIfoodLink('b1', 'ERRADO')).toMatchObject({ status: 400 });
    expect((await ctx.ifoodStatus('b1')).status).toBe('pending_code');
  });
});

describe('modo só CRM (padrão): pedido do iFood não vira comanda', () => {
  it('grava a venda uma vez só, não confirma no iFood e tira da soma se cancelar', async () => {
    delete process.env.IFOOD_COMANDA;
    const ctx = await carregar();
    await vincular(ctx);
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder());
    const placed = evento('PLC');
    ctx.fake.state.events = [placed, { ...placed }, evento('CFM')];
    await ctx.pollIfoodConnection('b1');
    ctx.fake.state.events = [placed];
    await ctx.pollIfoodConnection('b1');

    expect(await pedidos(ctx)).toEqual([]);
    const vendas = await ctx.readCollection<PlatformSale>('platform-sales');
    expect(vendas).toHaveLength(1);
    expect(vendas[0]).toMatchObject({
      businessId: 'b1',
      platform: 'ifood',
      externalId: 'ifood:ifood-order-1',
      orders: 1,
      total: 125.79,
      status: 'ok',
      from: 'integration',
      customerName: 'Joana Lima'
    });
    expect(chamadas(ctx, /\/(confirm|startPreparation|dispatch)$/)).toHaveLength(0);

    ctx.fake.state.events = [evento('CAN')];
    await ctx.pollIfoodConnection('b1');
    expect((await ctx.readCollection<PlatformSale>('platform-sales'))[0].status).toBe('cancelled');
    expect(await ctx.ifoodStatus('b1')).toMatchObject({ ticketMode: false, ordersImported: 1 });
  });
});

describe('importação dos pedidos', () => {
  it('importa o pedido de exemplo uma vez só, com itens, endereço e pagamento online', async () => {
    const ctx = await carregar();
    await vincular(ctx);
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder());
    const placed = evento('PLC');
    ctx.fake.state.events = [placed, { ...placed }];
    await ctx.pollIfoodConnection('b1');
    // O iFood pode mandar o mesmo evento de novo (sem ack recebido, por exemplo).
    ctx.fake.state.events = [placed];
    await ctx.pollIfoodConnection('b1');

    const [order, ...rest] = await pedidos(ctx);
    expect(rest).toHaveLength(0);
    expect(order).toMatchObject({
      source: 'ifood',
      externalId: 'ifood:ifood-order-1',
      status: 'waiting',
      customerName: 'Joana Lima',
      customerPhone: '',
      fulfillment: 'delivery',
      subtotal: 127.8,
      deliveryFee: 7.99,
      discount: 10,
      total: 125.79,
      payment: 'card',
      note: 'Interfone quebrado',
      ifood: {
        displayId: '4821',
        orderId: 'ifood-order-1',
        prepaid: true,
        deliveredBy: 'IFOOD',
        pickupCode: '7788',
        phoneLocalizer: '12345678'
      }
    });
    expect(order.paymentLabel).toBe('Pago online no iFood (Cartão de crédito VISA)');
    expect(order.address).toMatchObject({
      street: 'Rua das Flores',
      number: '120',
      neighborhood: 'Centro',
      cep: '01001000',
      state: 'SP',
      latitude: -23.55
    });
    expect(order.address?.complement).toContain('Ref.: Perto da padaria');
    // Produto do cardápio reconhecido pelo nome; o outro entra como item avulso com o preço do iFood.
    expect(order.items[0]).toMatchObject({
      productId: 'p-calabresa',
      quantity: 2,
      unitPrice: 57.9,
      total: 115.8,
      note: 'Sem cebola',
      options: [{ name: 'Borda de catupiry', price: 8 }]
    });
    expect(order.items[1]).toMatchObject({ productId: '', name: 'Guaraná 2L (iFood)', unitPrice: 12, total: 12 });
    expect(ctx.fake.state.acked).toContain(placed.id);
  });

  it('só confirma o evento (ack) depois de gravar; falhou, o evento volta no próximo polling', async () => {
    const ctx = await carregar();
    await vincular(ctx);
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder());
    const placed = evento('PLC');
    ctx.fake.state.events = [placed];
    ctx.fake.state.detailsFailures = 1;
    await ctx.pollIfoodConnection('b1');
    expect(await pedidos(ctx)).toHaveLength(0);
    expect(ctx.fake.state.acked).toHaveLength(0);
    expect((await ctx.ifoodStatus('b1')).lastPollOk).toBe(false);

    await ctx.pollIfoodConnection('b1');
    expect(await pedidos(ctx)).toHaveLength(1);
    expect(ctx.fake.state.acked).toEqual([placed.id]);
    // No momento do ack o pedido já estava no banco.
    expect(ctx.fake.state.ordersAtAck).toEqual([1]);
  });

  it('dinheiro na entrega com troco, retirada e agendado', async () => {
    const ctx = await carregar();
    await vincular(ctx);
    const scheduled = new Date(Date.now() + 3 * 3600_000).toISOString();
    ctx.fake.state.orders.set(
      'ifood-order-2',
      ifoodOrder({
        id: 'ifood-order-2',
        displayId: '9001',
        orderType: 'TAKEOUT',
        orderTiming: 'SCHEDULED',
        schedule: { deliveryDateTimeStart: scheduled, deliveryDateTimeEnd: scheduled },
        delivery: undefined,
        total: { subTotal: 127.8, deliveryFee: 0, benefits: 0, orderAmount: 127.8 },
        payments: {
          prepaid: 0,
          pending: 127.8,
          methods: [{ value: 127.8, currency: 'BRL', method: 'CASH', type: 'OFFLINE', cash: { changeFor: 150 } }]
        }
      })
    );
    ctx.fake.state.events = [evento('PLC', 'ifood-order-2')];
    await ctx.pollIfoodConnection('b1');
    const [order] = await pedidos(ctx);
    expect(order).toMatchObject({
      fulfillment: 'pickup',
      payment: 'cash',
      changeFor: 150,
      scheduledFor: scheduled,
      ifood: { prepaid: false, displayId: '9001' }
    });
    expect(order.address).toBeUndefined();
    expect(order.paymentLabel?.replace(/\s/g, ' ')).toBe('A receber na entrega: Dinheiro · troco para R$ 150,00');
    expect(order.paidAt).toBeUndefined();
  });

  it('com o aceite automático, entra em preparo e é confirmado no iFood', async () => {
    const ctx = await carregar();
    await ctx.writeCollection('storefront-settings', [
      { id: 'b1', businessId: 'b1', slug: 'x', autoAcceptOrders: true }
    ]);
    await vincular(ctx);
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder());
    ctx.fake.state.events = [evento('PLC')];
    await ctx.pollIfoodConnection('b1');
    const [order] = await pedidos(ctx);
    expect(order.status).toBe('preparing');
    expect(order.ifood?.confirmedAt).toBeTruthy();
    expect(chamadas(ctx, /\/orders\/ifood-order-1\/confirm$/)).toHaveLength(1);
    expect(chamadas(ctx, /\/orders\/ifood-order-1\/startPreparation$/)).toHaveLength(1);
  });
});

describe('PDV → iFood', () => {
  async function comPedido(overrides: Partial<IfoodOrderDetails> = {}) {
    const ctx = await carregar();
    await vincular(ctx);
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder(overrides));
    ctx.fake.state.events = [evento('PLC')];
    await ctx.pollIfoodConnection('b1');
    const [order] = await pedidos(ctx);
    return { ctx, order };
  }

  it('aceitar no PDV confirma e inicia o preparo; pronto, com entregador do iFood, avisa "pronto para retirada"', async () => {
    const { ctx, order } = await comPedido();
    await ctx.changeOrderStatus(BUSINESS, order.id, 'preparing');
    await vi.waitFor(() => expect(chamadas(ctx, /\/startPreparation$/)).toHaveLength(1));
    expect(chamadas(ctx, /\/confirm$/)).toHaveLength(1);
    await ctx.changeOrderStatus(BUSINESS, order.id, 'delivery');
    await vi.waitFor(() => expect(chamadas(ctx, /\/readyToPickup$/)).toHaveLength(1));
    expect(chamadas(ctx, /\/dispatch$/)).toHaveLength(0);
    // Concluir depois de pronto não repete ações no iFood.
    await ctx.changeOrderStatus(BUSINESS, order.id, 'finished');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chamadas(ctx, /\/(confirm|readyToPickup|dispatch)$/)).toHaveLength(2);
  });

  it('entrega própria da loja: "saiu para entrega" despacha no iFood', async () => {
    const { ctx, order } = await comPedido({ delivery: { ...ifoodOrder().delivery!, deliveredBy: 'MERCHANT' } });
    await ctx.changeOrderStatus(BUSINESS, order.id, 'delivery');
    await vi.waitFor(() => expect(chamadas(ctx, /\/dispatch$/)).toHaveLength(1));
    expect(chamadas(ctx, /\/confirm$/)).toHaveLength(1);
  });

  it('cancelar no PDV pede o cancelamento ao iFood com o código escolhido', async () => {
    const { ctx, order } = await comPedido();
    const { notifyOrderChange } = await import('../orderHooks');
    await ctx.mutateCollection<StorefrontOrder, true>('storefront-orders', (items) => ({
      items: items.map((item) => ({ ...item, status: 'cancelled' as const, cancelReason: 'out_of_stock' as const })),
      result: true
    }));
    const [cancelled] = await pedidos(ctx);
    notifyOrderChange({ order: cancelled, previousStatus: 'waiting', cancellationCode: '503' });
    await vi.waitFor(() => expect(chamadas(ctx, /\/requestCancellation$/)).toHaveLength(1));
    expect(JSON.parse(chamadas(ctx, /\/requestCancellation$/)[0].body)).toEqual({
      reason: 'Item indisponível',
      cancellationCode: '503'
    });
    await vi.waitFor(async () =>
      expect((await pedidos(ctx))[0].ifood).toMatchObject({
        cancelRequestedAt: expect.any(String),
        cancelPreviousStatus: 'waiting',
        cancellationCode: '503'
      })
    );
    expect(order.id).toBe(cancelled.id);
  });

  it('erro do iFood não trava a mudança de etapa: o pedido muda e guarda o aviso', async () => {
    const { ctx, order } = await comPedido();
    ctx.fake.state.networkDown = true;
    const updated = await ctx.changeOrderStatus(BUSINESS, order.id, 'preparing');
    expect(updated?.status).toBe('preparing');
    await vi.waitFor(async () =>
      expect((await pedidos(ctx))[0].ifood?.syncError).toContain('A etapa não chegou ao iFood')
    );
    ctx.fake.state.networkDown = false;
    const retried = await ctx.retryIfoodSync('b1', order.id);
    expect(retried?.ifood?.syncError).toBeUndefined();
    expect(retried?.ifood?.confirmedAt).toBeTruthy();
  });
});

describe('iFood → PDV', () => {
  async function importado() {
    const ctx = await carregar();
    await vincular(ctx);
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder());
    ctx.fake.state.events = [evento('PLC')];
    await ctx.pollIfoodConnection('b1');
    return ctx;
  }

  it('cancelado pelo cliente/iFood aparece cancelado no PDV com aviso, sem devolver ao iFood', async () => {
    const ctx = await importado();
    ctx.fake.state.events = [
      evento('CAN', 'ifood-order-1', { metadata: { CANCEL_ORIGIN: 'CONSUMER', CANCEL_REASON: 'Cliente desistiu' } })
    ];
    await ctx.pollIfoodConnection('b1');
    const [order] = await pedidos(ctx);
    expect(order.status).toBe('cancelled');
    expect(order.ifood).toMatchObject({ cancelledByIfood: true, status: 'CANCELLED' });
    expect(order.ifood?.notice).toBe('Pedido cancelado pelo cliente no iFood: Cliente desistiu');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chamadas(ctx, /\/requestCancellation$/)).toHaveLength(0);
  });

  it('confirmado fora do PDV acompanha no quadro; cancelamento recusado pelo iFood volta à etapa anterior', async () => {
    const ctx = await importado();
    ctx.fake.state.events = [evento('CFM')];
    await ctx.pollIfoodConnection('b1');
    expect((await pedidos(ctx))[0].status).toBe('preparing');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chamadas(ctx, /\/confirm$/)).toHaveLength(0);

    await ctx.mutateCollection<StorefrontOrder, true>('storefront-orders', (items) => ({
      items: items.map((item) => ({
        ...item,
        status: 'cancelled' as const,
        ifood: {
          ...item.ifood!,
          cancelRequestedAt: new Date().toISOString(),
          cancelPreviousStatus: 'preparing' as const
        }
      })),
      result: true
    }));
    ctx.fake.state.events = [evento('CARF')];
    await ctx.pollIfoodConnection('b1');
    const [order] = await pedidos(ctx);
    expect(order.status).toBe('preparing');
    expect(order.ifood?.notice).toContain('O iFood recusou o cancelamento');
  });

  it('cliente pede cancelamento pela plataforma de negociação: a loja responde pelo PDV', async () => {
    const ctx = await importado();
    ctx.fake.state.events = [
      evento('HSD', 'ifood-order-1', {
        metadata: {
          disputeId: 'disp-1',
          action: 'CANCELLATION',
          message: 'Demorou demais',
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          timeoutAction: 'ACCEPT_CANCELLATION'
        }
      })
    ];
    await ctx.pollIfoodConnection('b1');
    const [order] = await pedidos(ctx);
    expect(order.ifood?.dispute).toMatchObject({ id: 'disp-1', message: 'Demorou demais' });
    const answered = await ctx.answerIfoodDispute('b1', order.id, true);
    expect('error' in answered).toBe(false);
    expect(chamadas(ctx, /\/disputes\/disp-1\/accept$/)).toHaveLength(1);
    expect((await pedidos(ctx))[0].ifood?.dispute).toBeUndefined();
  });
});

describe('token e resiliência do worker', () => {
  it('renova o token pelo expiresIn e também quando o iFood responde 401', async () => {
    const ctx = await carregar();
    await vincular(ctx);
    await ctx.mutateCollection<{ id: string; accessTokenExpiresAt?: string }, true>('ifood-connections', (items) => ({
      items: items.map((item) => ({ ...item, accessTokenExpiresAt: new Date(Date.now() - 1000).toISOString() })),
      result: true
    }));
    await ctx.pollIfoodConnection('b1');
    expect(ctx.fake.state.refreshCount).toBe(1);
    const polling = chamadas(ctx, /events:polling$/).at(-1)!;
    expect(polling.headers.Authorization).toBe('Bearer token-renovado-1');
    expect(polling.headers['x-polling-merchants']).toBe('m1');
    const refresh = new URLSearchParams(chamadas(ctx, /oauth\/token$/).at(-1)!.body);
    expect(refresh.get('grantType')).toBe('refresh_token');
    expect(refresh.get('refreshToken')).toBe('refresh-inicial');

    ctx.fake.state.pollingUnauthorized = 1;
    await ctx.pollIfoodConnection('b1');
    expect(ctx.fake.state.refreshCount).toBe(2);
    expect(chamadas(ctx, /events:polling$/).at(-1)!.headers.Authorization).toBe('Bearer token-renovado-2');
  });

  it('falha de rede não derruba a rodada: registra, espera mais e volta sozinho', async () => {
    const ctx = await carregar();
    await vincular(ctx);
    ctx.fake.state.networkDown = true;
    const first = await ctx.runIfoodPollingCycle(Date.now());
    expect(first).toEqual({ polled: 1, failed: 1 });
    let status = await ctx.ifoodStatus('b1');
    expect(status.lastPollOk).toBe(false);
    expect(status.lastError).toContain('Sem resposta do iFood');

    ctx.fake.state.networkDown = false;
    ctx.fake.state.orders.set('ifood-order-1', ifoodOrder());
    ctx.fake.state.events = [evento('PLC')];
    const second = await ctx.runIfoodPollingCycle(Date.now());
    expect(second).toEqual({ polled: 1, failed: 0 });
    status = await ctx.ifoodStatus('b1');
    expect(status.lastPollOk).toBe(true);
    expect(status.ordersImported).toBe(1);
  });

  it('o worker não liga sem credenciais ou com IFOOD_POLLING=0', async () => {
    delete process.env.IFOOD_CLIENT_SECRET;
    let ctx = await carregar();
    expect(ctx.startIfoodWorker()).toBe(false);
    process.env.IFOOD_CLIENT_SECRET = 'client-secret-teste';
    process.env.IFOOD_POLLING = '0';
    ctx = await carregar();
    expect(ctx.startIfoodWorker()).toBe(false);
    delete process.env.IFOOD_POLLING;
    ctx = await carregar();
    expect(ctx.startIfoodWorker()).toBe(true);
    ctx.stopIfoodWorker();
  });
});
