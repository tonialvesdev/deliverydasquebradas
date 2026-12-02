import { describe, expect, it } from 'vitest';
import type { MenuProduct } from '../../types';
import type { PdvOrder } from '../pdv/types';
import { isOff, matchesRouteSearch, menuCounts, quickMenu, routeGroups, storeState } from './gestor';

let next = 1;
const order = (changes: Partial<PdvOrder> = {}): PdvOrder => ({
  id: next++,
  customer: 'Ana Lima',
  customerOrders: 1,
  phone: '',
  address: '',
  items: [],
  total: 'R$ 30,00',
  payment: 'Pix',
  time: '12:00',
  stage: 'delivery',
  fulfillment: 'delivery',
  deliveryAddress: {
    cep: '',
    street: 'Rua A',
    number: '1',
    complement: '',
    neighborhood: 'Curicica',
    city: 'Rio',
    state: 'RJ',
    latitude: -22.95,
    longitude: -43.38
  },
  ...changes
});

describe('entregas por entregador', () => {
  it('junta em rota e prontos de entrega por entregador; o sem entregador fica por último', () => {
    const groups = routeGroups(
      [
        order({ courierId: 'c1', courierName: 'Diogo' }),
        order({ courierId: 'c1', courierName: 'Diogo', stage: 'ready' }),
        order({ courierId: 'c2', courierName: 'Tiago' }),
        order({}),
        // Fora: retirada, em preparo e cancelado.
        order({ fulfillment: 'pickup', stage: 'ready' }),
        order({ stage: 'preparing', courierId: 'c1' }),
        order({ cancelled: true, courierId: 'c2' })
      ],
      []
    );
    expect(groups.map((group) => [group.name, group.orders.length])).toEqual([
      ['Diogo', 2],
      ['Tiago', 1],
      ['Sem entregador', 1]
    ]);
  });

  it('a posição ao vivo vai para o grupo do entregador; entregador sem pedido também aparece', () => {
    const at = new Date().toISOString();
    const groups = routeGroups(
      [order({ courierId: 'c1', courierName: 'Diogo' })],
      [
        { courierId: 'c1', name: 'Diogo', latitude: -22.9, longitude: -43.3, at },
        { courierId: 'c3', name: 'Marcelo', latitude: -22.8, longitude: -43.2, at }
      ]
    );
    expect(groups[0].location?.latitude).toBe(-22.9);
    expect(groups[1]).toMatchObject({ name: 'Marcelo', orders: [] });
  });

  it('busca por cliente, número, bairro ou entregador', () => {
    const [group] = routeGroups([order({ id: 4821, courierId: 'c1', courierName: 'Diogo' })], []);
    const item = group.orders[0];
    expect(matchesRouteSearch(group, item, '#4821')).toBe(true);
    expect(matchesRouteSearch(group, item, 'curicica')).toBe(true);
    expect(matchesRouteSearch(group, undefined, 'diogo')).toBe(true);
    expect(matchesRouteSearch(group, item, 'barra')).toBe(false);
  });
});

describe('cardápio rápido', () => {
  const product = (name: string, category: string, extra: Partial<MenuProduct> = {}): MenuProduct => ({
    id: name,
    businessId: 'b',
    name,
    description: '',
    category,
    price: 10,
    available: true,
    ...extra
  });
  const products = [
    product('Frango assado', 'Assados'),
    product('Linguiça', 'Assados', { soldOut: true }),
    product('Coca 2L', 'Bebidas', { available: false }),
    product('Guaraná', 'Bebidas', { soldOut: true })
  ];

  it('agrupa por categoria e filtra por busca e situação', () => {
    expect(quickMenu(products, '', 'all').map((category) => category.products.length)).toEqual([2, 2]);
    expect(quickMenu(products, 'coca', 'all')[0].products.map((item) => item.name)).toEqual(['Coca 2L']);
    expect(quickMenu(products, 'bebidas', 'all')[0].products).toHaveLength(2);
    expect(
      quickMenu(products, '', 'soldOut').flatMap((category) => category.products.map((item) => item.name))
    ).toEqual(['Linguiça', 'Guaraná']);
    expect(quickMenu(products, '', 'paused')[0].products.map((item) => item.name)).toEqual(['Coca 2L']);
  });

  it('categoria toda fora do ar e contadores', () => {
    const [assados, bebidas] = quickMenu(products, '', 'all');
    expect(assados.allOff).toBe(false);
    expect(bebidas.allOff).toBe(true);
    expect(isOff(products[0])).toBe(false);
    expect(menuCounts(products)).toEqual({ paused: 1, soldOut: 2 });
  });
});

describe('situação da loja', () => {
  const settings = { enabled: true, acceptingOrders: true, deliveryEnabled: true, pickupEnabled: true };

  it('aberta quando tudo está certo', () => {
    const state = storeState({
      online: true,
      settings,
      opening: { open: true, text: 'Aberto até 21:00' },
      activeZones: 2
    });
    expect(state.state).toBe('open');
    expect(state.checks.every((check) => check.ok)).toBe(true);
  });

  it('pausada, fora do horário e cardápio desligado', () => {
    expect(
      storeState({ online: true, settings: { ...settings, acceptingOrders: false }, opening: null, activeZones: 1 })
        .state
    ).toBe('paused');
    const closed = storeState({
      online: true,
      settings,
      opening: { open: false, text: 'Abre às 18:00' },
      activeZones: 1
    });
    expect(closed.state).toBe('closed');
    expect(closed.checks.find((check) => check.id === 'hours')).toMatchObject({ ok: false, fix: 'horarios' });
    expect(
      storeState({ online: true, settings: { ...settings, enabled: false }, opening: null, activeZones: 1 }).state
    ).toBe('off');
  });

  it('sem área de entrega: só retirada; sem retirada também, fica fechada', () => {
    const pickupOnly = storeState({ online: true, settings, opening: null, activeZones: 0 });
    expect(pickupOnly.state).toBe('open');
    expect(pickupOnly.checks.find((check) => check.id === 'service')).toMatchObject({
      label: 'Só retirada',
      fix: 'areas-de-entrega'
    });
    expect(
      storeState({ online: true, settings: { ...settings, pickupEnabled: false }, opening: null, activeZones: 0 }).state
    ).toBe('closed');
  });

  it('sem internet avisa, sem fechar a loja', () => {
    const state = storeState({ online: false, settings, opening: null, activeZones: 1 });
    expect(state.state).toBe('open');
    expect(state.checks[0]).toMatchObject({ id: 'online', ok: false });
  });

  it('carregando enquanto não há ajustes', () => {
    expect(storeState({ online: true, settings: null, opening: null, activeZones: null }).state).toBe('loading');
  });
});
