import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Business,
  MenuProduct,
  StorefrontDelivery,
  StorefrontOrder,
  StorefrontSettings,
  User
} from '../../src/types';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;
let esperarEfeitos: (() => Promise<unknown>) | undefined;

const dono = (id: string, businessId: string): User => ({
  id,
  name: 'Dono',
  email: `${id}@x.com`,
  businessId,
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
});
const loja = (id: string, name: string, segment: string) =>
  ({ id, userId: `dono-${id}`, name, segment, city: 'São Paulo', state: 'SP', description: '' }) as unknown as Business;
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
  estimatedDeliveryMinutes: 45,
  estimatedPickupMinutes: 20,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra
});
const area = (businessId: string, fee: number): StorefrontDelivery =>
  ({
    id: businessId,
    businessId,
    address: { center: [-23.55, -46.63], neighborhood: 'Centro' },
    zones: [{ id: 'z1', name: 'Perto', active: true, fee, radiusKm: 3, center: [-23.55, -46.63], minimumOrder: 0 }]
  }) as unknown as StorefrontDelivery;
const produto = (businessId: string, name: string): MenuProduct =>
  ({
    id: `${businessId}-${name}`,
    businessId,
    name,
    description: '',
    category: 'X',
    price: 30,
    available: true
  }) as MenuProduct;
const pedido = (businessId: string, extra: Partial<StorefrontOrder>): StorefrontOrder =>
  ({
    id: `${businessId}-${Math.random()}`,
    publicToken: 'x',
    businessId,
    orderNumber: 1,
    customerName: 'Ana',
    customerPhone: '11999999999',
    fulfillment: 'delivery',
    items: [],
    subtotal: 100,
    deliveryFee: 5,
    total: 105,
    payment: 'cash',
    status: 'finished',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...extra
  }) as StorefrontOrder;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono('dono-a', 'a'), dono('dono-b', 'b'), dono('dono-c', 'c')]);
  await repositorio.writeCollection<Business>('businesses', [
    loja('a', 'Burguer do Zé', 'Hamburgueria'),
    loja('b', 'Pizza da Vila', 'Pizzaria'),
    loja('c', 'Loja Escondida', 'Outro')
  ]);
  await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [
    ajustes('a'),
    ajustes('b', { acceptingOrders: false }),
    ajustes('c', { marketplace: { listed: false } })
  ]);
  await repositorio.writeCollection<StorefrontDelivery>('storefront-delivery', [area('a', 0), area('b', 7)]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [
    produto('a', 'X-Bacon'),
    produto('b', 'Pizza calabresa')
  ]);
  const agora = new Date().toISOString();
  await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
    pedido('a', { review: { rating: 5, createdAt: agora }, marketplace: true }),
    pedido('a', { review: { rating: 4, createdAt: agora }, marketplace: true, discount: 20 }),
    pedido('a', { marketplace: true, status: 'cancelled' }),
    pedido('b', { review: { rating: 3, createdAt: agora } })
  ]);
  esperarEfeitos = (await import('./orderEffects')).settleOrderEffects;
  const servico = await import('./marketplace');
  servico.clearMarketplaceCache();
  return { repositorio, servico };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'dq-marketplace-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await esperarEfeitos?.();
  fechar?.();
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('vitrine do app', () => {
  it('lista as lojas com categoria, nota e taxa; quem saiu do app não aparece', async () => {
    const { servico } = await iniciar();
    const lojas = await servico.marketplaceStores();
    expect(lojas.map((item) => item.slug).sort()).toEqual(['loja-a', 'loja-b']);
    const ze = lojas.find((item) => item.slug === 'loja-a')!;
    expect(ze).toMatchObject({ name: 'Burguer do Zé', category: 'lanches', open: true, rating: 4.5, ratingCount: 2 });
    expect(ze.deliveryFee).toBe(0);
    expect(ze.deliversHere).toBeNull();
    const vila = lojas.find((item) => item.slug === 'loja-b')!;
    expect(vila).toMatchObject({ category: 'pizza', open: false, deliveryFee: 7, rating: 3 });
  });

  it('com o endereço do cliente: distância e se entrega lá', async () => {
    const { servico } = await iniciar();
    const perto = await servico.marketplaceStores([-23.551, -46.631]);
    expect(perto.find((item) => item.slug === 'loja-a')).toMatchObject({ deliversHere: true, deliveryFee: 0 });
    expect(perto.find((item) => item.slug === 'loja-a')!.distanceKm).toBeLessThan(1);
    const longe = await servico.marketplaceStores([-22.9, -43.2]);
    expect(longe.find((item) => item.slug === 'loja-a')!.deliversHere).toBe(false);
  });

  it('destaque e loja escondida pelo administrador', async () => {
    const { repositorio, servico } = await iniciar();
    await repositorio.writeCollection('marketplace-config', [
      { id: 'config', commissionPercent: 10, featured: ['loja-b'], hidden: ['loja-a'], banners: [], updatedAt: '' }
    ]);
    const lojas = await servico.marketplaceStores();
    expect(lojas.map((item) => [item.slug, item.featured])).toEqual([['loja-b', true]]);
  });

  it('busca pratos em todas as lojas', async () => {
    const { servico } = await iniciar();
    const pratos = await servico.marketplaceDishes('bacon');
    expect(pratos).toEqual([
      expect.objectContaining({ slug: 'loja-a', name: 'X-Bacon', storeName: 'Burguer do Zé', price: 30 })
    ]);
    expect(await servico.marketplaceDishes('a')).toEqual([]);
  });

  it('relatório: só pedidos do app, sem cancelados, comissão sobre os produtos', async () => {
    const { servico } = await iniciar();
    const relatorio = await servico.marketplaceReport(30);
    expect(relatorio).toMatchObject({ orders: 2, sales: 210, commissionPercent: 12 });
    // 12% de 100 + 12% de (100 - 20)
    expect(relatorio.commission).toBe(21.6);
    expect(relatorio.stores).toEqual([
      expect.objectContaining({ businessId: 'a', name: 'Burguer do Zé', orders: 2, commission: 21.6 })
    ]);
  });

  it('Central: visão geral da comissão, lojas no app e fila da rede', async () => {
    const { servico } = await iniciar();
    const visao = await servico.visaoGeralDoMarketplace([{ situacao: 'em_analise' }, { situacao: 'aprovado' }]);
    // Loja A: dois pedidos do app (um com R$ 20 de desconto) e um cancelado, que não conta. Comissão de 12%.
    expect(visao.hoje).toEqual({ pedidos: 2, vendas: 210, comissao: 21.6 });
    expect(visao.mes).toEqual(visao.hoje);
    expect(visao.serie).toHaveLength(14);
    expect(visao.serie.at(-1)).toMatchObject({ pedidos: 2, comissao: 21.6 });
    // A e B aparecem no app (C saiu); só A está aberta; B não teve pedido do app na semana.
    expect(visao.lojas).toEqual({ cadastradas: 3, noApp: 2, abertasAgora: 1, semPedidoNaSemana: 1 });
    expect(visao.rede).toEqual({ emAnalise: 1, aprovados: 1 });
  });

  it('Central: lojas com o dono e o que venderam pelo app', async () => {
    const { servico } = await iniciar();
    const { lojas, comissaoPercentual } = await servico.lojasDaCentral();
    expect(comissaoPercentual).toBe(12);
    expect(lojas.map((item) => item.nome)).toEqual(['Burguer do Zé', 'Loja Escondida', 'Pizza da Vila']);
    expect(lojas[0]).toMatchObject({
      donoEmail: 'dono-a@x.com',
      noApp: true,
      aberta: true,
      ultimos30: { pedidos: 2, vendas: 210, comissao: 21.6 }
    });
    expect(lojas.find((item) => item.nome === 'Loja Escondida')).toMatchObject({ noApp: false });
    expect(lojas.find((item) => item.nome === 'Pizza da Vila')).toMatchObject({ noApp: true, aberta: false });
  });
});

describe('pedido pela vitrine', () => {
  it('sai marcado como do app só quando vem com via=marketplace', async () => {
    const { repositorio } = await iniciar();
    await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [ajustes('a')]);
    const rotas = await import('../routes/storefront');
    const store = (await rotas.resolvePublicStore('loja-a'))!;
    const base = {
      customerName: 'Ana',
      customerPhone: '11988887777',
      fulfillment: 'pickup',
      payment: 'cash',
      items: [{ productId: 'a-X-Bacon', quantity: 1 }]
    };
    const doApp = await rotas.createStorefrontOrder(store, { ...base, via: 'marketplace' });
    const doLink = await rotas.createStorefrontOrder(store, base);
    if ('error' in doApp || 'error' in doLink) throw new Error('pedido recusado');
    expect(doApp.order.marketplace).toBe(true);
    expect(doLink.order.marketplace).toBeUndefined();
  });
});
