import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuCategory, MenuProduct, PublicStorefront, User } from '../../src/types';
import { scheduleSlots } from '../../src/utils/agendamento';
import { weekMinute } from '../../src/utils/horario';

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const loja = { id: 'b', userId: 'dono', name: 'Pizzaria Bella', city: 'Rio', state: 'RJ' } as Business;
const dono: User = {
  id: 'dono',
  name: 'Marina Dona',
  email: 'dono@x.com',
  businessId: 'b',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
};
const item = (id: string, category: string, extra: Partial<MenuProduct> = {}) => ({
  id,
  name: id,
  description: '',
  category,
  price: 10,
  available: true,
  ...extra
});

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [
    { ...item('pizza', 'Pizzas'), businessId: 'b' },
    { ...item('suco', 'Bebidas'), businessId: 'b' }
  ]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-session-token': createSession(dono.id) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const texto = await resposta.text();
    return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
  };
  return { chamar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-categorias-'));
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

describe('categorias do cardápio', () => {
  it('cardápio antigo (sem categorias salvas) ganha as categorias dos produtos, na ordem deles', async () => {
    const c = await iniciar();
    const painel = await c.chamar('GET', '/api/storefront');
    expect(painel.corpo.categories.map((category: MenuCategory) => category.name)).toEqual(['Pizzas', 'Bebidas']);
  });

  it('a ordem, a pausa e os itens esgotados valem no cardápio digital', async () => {
    const c = await iniciar();
    const salvo = await c.chamar('PUT', '/api/storefront/menu', {
      products: [
        item('pizza', 'Pizzas'),
        item('suco', 'Bebidas'),
        item('coca', 'Bebidas', { soldOut: true }),
        item('pudim', 'Sobremesas'),
        item('bala', 'Balcão')
      ],
      categories: [
        { name: 'Bebidas' },
        { name: 'Pizzas' },
        { name: 'Sobremesas', paused: true },
        { name: 'Balcão', channels: { storefront: false, pdv: true } },
        { name: 'Vazia' }
      ]
    });
    expect(salvo.status).toBe(200);
    expect(salvo.corpo.categories.map((category: MenuCategory) => category.name)).toEqual([
      'Bebidas',
      'Pizzas',
      'Sobremesas',
      'Balcão',
      'Vazia'
    ]);
    expect(salvo.corpo.products.find((product: MenuProduct) => product.id === 'coca').soldOut).toBe(true);

    const slug = (await c.chamar('GET', '/api/storefront')).corpo.settings.slug;
    const publico = (await c.chamar('GET', `/api/storefront/public/${slug}`)).corpo as PublicStorefront;
    expect(publico.products.map((product) => product.id)).toEqual(['suco', 'coca', 'pizza']);
    expect(publico.products.find((product) => product.id === 'coca')?.soldOut).toBe(true);
  });

  it('o servidor recusa pedido com item esgotado ou de categoria pausada, mesmo vindo do navegador', async () => {
    const c = await iniciar();
    await c.chamar('PUT', '/api/storefront/menu', {
      products: [item('pizza', 'Pizzas', { soldOut: true }), item('pudim', 'Doces'), item('suco', 'Bebidas')],
      categories: [{ name: 'Pizzas' }, { name: 'Doces', paused: true }, { name: 'Bebidas' }]
    });
    await c.chamar('PUT', '/api/storefront/settings', { pickupEnabled: true, acceptingOrders: true });
    const slug = (await c.chamar('GET', '/api/storefront')).corpo.settings.slug;
    const pedir = (productId: string) =>
      c.chamar('POST', `/api/storefront/public/${slug}/orders`, {
        customerName: 'Ana',
        customerPhone: '21988887777',
        fulfillment: 'pickup',
        payment: 'cash',
        items: [{ productId, quantity: 1 }]
      });
    const esgotado = await pedir('pizza');
    expect(esgotado.status).toBe(400);
    expect(esgotado.corpo.message).toBe('pizza esgotou. Tire do carrinho para continuar.');
    const pausado = await pedir('pudim');
    expect(pausado.status).toBe(400);
    expect(pausado.corpo.message).toBe('pudim não está disponível agora. Tire do carrinho para continuar.');
    expect((await pedir('suco')).status).toBe(201);
  });

  it('pedido agendado só passa se o item estiver à venda na hora agendada', async () => {
    const c = await iniciar();
    const hoje = Math.floor(weekMinute(new Date()) / 1440);
    await c.chamar('PUT', '/api/storefront/menu', {
      products: [item('feijoada', 'Só hoje'), item('suco', 'Bebidas')],
      categories: [{ name: 'Só hoje', schedule: { days: [hoje], start: '00:00', end: '23:59' } }, { name: 'Bebidas' }]
    });
    const scheduling = { enabled: true, minLeadMinutes: 60, maxDays: 2 };
    await c.chamar('PUT', '/api/storefront/settings', { pickupEnabled: true, acceptingOrders: true, scheduling });
    const painel = (await c.chamar('GET', '/api/storefront')).corpo;
    // Primeiro horário oferecido amanhã (o cardápio oferece os mesmos).
    const amanha = scheduleSlots(painel.settings, new Date()).find((dia) => dia.label === 'Amanhã')!.slots[0].value;
    const agendar = (productId: string) =>
      c.chamar('POST', `/api/storefront/public/${painel.settings.slug}/orders`, {
        customerName: 'Ana',
        customerPhone: '21988887777',
        fulfillment: 'pickup',
        payment: 'cash',
        scheduledFor: amanha,
        items: [{ productId, quantity: 1 }]
      });
    const fora = await agendar('feijoada');
    expect(fora.status).toBe(400);
    expect(fora.corpo.message).toBe(
      'feijoada não está disponível no horário agendado. Tire do carrinho para continuar.'
    );
    expect((await agendar('suco')).status).toBe(201);
  });

  it('o registro de atividades conta a pausa da categoria, sem "nova/removida" falsas no cardápio antigo', async () => {
    const c = await iniciar();
    // Cardápio antigo: categorias ainda não salvas, só nos produtos. O painel lê e devolve com os mesmos ids.
    const { categories } = (await c.chamar('GET', '/api/storefront')).corpo as { categories: MenuCategory[] };
    await c.chamar('PUT', '/api/storefront/menu', {
      products: [item('pizza', 'Pizzas'), item('suco', 'Bebidas')],
      categories: categories.map((category) => (category.name === 'Bebidas' ? { ...category, paused: true } : category))
    });
    const registros = (await c.chamar('GET', '/api/activity')).corpo.items as { details: string }[];
    expect(registros.map((registro) => registro.details)).toEqual(['Bebidas: categoria pausada']);
  });

  it('salvar só os produtos (PDV, importação) mantém as categorias e acrescenta as novas no fim', async () => {
    const c = await iniciar();
    await c.chamar('PUT', '/api/storefront/menu', {
      products: [item('pizza', 'Pizzas'), item('suco', 'Bebidas')],
      categories: [{ name: 'Bebidas', paused: true }, { name: 'Pizzas' }]
    });
    const catalogo = await c.chamar('PUT', '/api/storefront/catalog', {
      products: [item('pizza', 'Pizzas'), item('suco', 'Bebidas'), item('pudim', 'Doces')]
    });
    expect(catalogo.status).toBe(200);
    expect(Array.isArray(catalogo.corpo)).toBe(true);
    const categorias = (await c.chamar('GET', '/api/storefront')).corpo.categories as MenuCategory[];
    expect(categorias.map((category) => [category.name, Boolean(category.paused)])).toEqual([
      ['Bebidas', true],
      ['Pizzas', false],
      ['Doces', false]
    ]);
  });

  it('recusa categorias que não são lista e horário inválido vira "sempre"', async () => {
    const c = await iniciar();
    expect((await c.chamar('PUT', '/api/storefront/menu', { products: [] })).status).toBe(400);
    const salvo = await c.chamar('PUT', '/api/storefront/menu', {
      products: [item('pizza', 'Pizzas', { schedule: { days: [9], start: 'xx', end: '23:00' } })],
      categories: [{ name: 'Pizzas', schedule: { days: [5, 6], start: '18:00', end: '02:00' } }]
    });
    expect(salvo.corpo.products[0].schedule).toBeUndefined();
    expect(salvo.corpo.categories[0].schedule).toEqual({ days: [5, 6], start: '18:00', end: '02:00' });
  });
});

describe('pedido pelo cardápio digital', () => {
  it('troco para menos que o total é recusado; para mais, passa', async () => {
    const c = await iniciar();
    await c.chamar('PUT', '/api/storefront/settings', { pickupEnabled: true, acceptingOrders: true });
    const slug = (await c.chamar('GET', '/api/storefront')).corpo.settings.slug;
    const pedir = (changeFor: number) =>
      c.chamar('POST', `/api/storefront/public/${slug}/orders`, {
        customerName: 'Ana',
        customerPhone: '21988887777',
        fulfillment: 'pickup',
        payment: 'cash',
        changeFor,
        items: [{ productId: 'pizza', quantity: 2 }]
      });
    const pouco = await pedir(15);
    expect(pouco.status).toBe(422);
    expect(pouco.corpo.message).toMatch(
      /^O troco precisa ser para um valor igual ou maior que o total \(R\$\s20,00\)\.$/
    );
    const certo = await pedir(50);
    expect(certo.status).toBe(201);
    expect(certo.corpo.changeFor).toBe(50);
  });

  it('sem área de entrega ativa, o cardápio não oferece entrega', async () => {
    const c = await iniciar();
    await c.chamar('PUT', '/api/storefront/settings', { deliveryEnabled: true, pickupEnabled: true });
    const slug = (await c.chamar('GET', '/api/storefront')).corpo.settings.slug;
    const semArea = (await c.chamar('GET', `/api/storefront/public/${slug}`)).corpo as PublicStorefront;
    expect(semArea.settings.deliveryEnabled).toBe(false);
    await c.chamar('PUT', '/api/storefront/delivery', {
      address: {
        cep: '22031070',
        street: 'Rua A',
        number: '1',
        complement: '',
        neighborhood: 'B',
        city: 'Rio',
        state: 'RJ'
      },
      zones: [{ name: 'Centro', center: [-22.97, -43.18], radiusKm: 3, fee: 5, minimumOrder: 0, active: true }]
    });
    const comArea = (await c.chamar('GET', `/api/storefront/public/${slug}`)).corpo as PublicStorefront;
    expect(comArea.settings.deliveryEnabled).toBe(true);
  });
});

describe('gestor de cardápio: tamanho do envio', () => {
  it('salva cardápio com fotos passando de 2 MB pela rota /menu (mesmo limite do /catalog)', async () => {
    const c = await iniciar();
    // 5 fotos de ~600 KB: ~3 MB no total, cada uma dentro do limite de 700 KB por foto.
    const foto = `data:image/jpeg;base64,${'A'.repeat(600_000)}`;
    const produtos = Array.from({ length: 5 }, (_, i) => item(`p${i}`, 'Pizzas', { image: foto }));
    const salvo = await c.chamar('PUT', '/api/storefront/menu', {
      products: produtos,
      categories: [{ name: 'Pizzas' }]
    });
    expect(salvo.status).toBe(200);
    expect(salvo.corpo.products).toHaveLength(5);
  });
});
