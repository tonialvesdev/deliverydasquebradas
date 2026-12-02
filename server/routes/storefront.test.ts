import { describe, expect, it } from 'vitest';
import type { Business, StorefrontDelivery, StorefrontSettings } from '../../src/types';
import {
  applyAvailability,
  deliveryQuote,
  initialStorefrontOrderStatus,
  pointInsidePolygon,
  publicSlug,
  validImage
} from './storefront';
import type { MenuProduct } from '../../src/types';
import { noticeStepFor } from '../../src/utils/avisos';

describe('foto do produto', () => {
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  it('aceita data URL de imagem', () => {
    expect(validImage(png)).toBe(png);
    expect(validImage(png.replace('image/png', 'image/jpeg'))).toBeTruthy();
  });

  it('recusa texto qualquer, outro tipo de arquivo e foto grande demais', () => {
    expect(validImage('https://exemplo.com/foto.png')).toBeUndefined();
    expect(validImage('data:text/html;base64,PHNjcmlwdD4=')).toBeUndefined();
    expect(validImage(`data:image/png;base64,${'A'.repeat(700_001)}`)).toBeUndefined();
    expect(validImage(undefined)).toBeUndefined();
  });
});

const settings: StorefrontSettings = {
  id: 'business-123456',
  businessId: 'business-123456',
  slug: 'pizzaria-123456',
  enabled: true,
  acceptingOrders: true,
  deliveryEnabled: true,
  pickupEnabled: true,
  defaultDeliveryFee: 6,
  minimumOrder: 20,
  estimatedDeliveryMinutes: 50,
  estimatedPickupMinutes: 25,
  updatedAt: new Date(0).toISOString()
};

const delivery: StorefrontDelivery = {
  id: settings.businessId,
  businessId: settings.businessId,
  address: null,
  updatedAt: new Date(0).toISOString(),
  zones: [
    {
      id: 'centro',
      name: 'Centro',
      center: [-23.55, -46.63],
      radiusKm: 0,
      fee: 8,
      minimumOrder: 35,
      active: true,
      color: '#3273ff',
      points: [
        [-23.6, -46.7],
        [-23.5, -46.7],
        [-23.5, -46.6],
        [-23.6, -46.6]
      ]
    }
  ]
};

describe('cardápio público', () => {
  it('gera um endereço público estável e sem acentos', () => {
    expect(publicSlug({ id: 'ABCDEF-123', name: 'Açaí da Praça' } as Business)).toBe('acai-da-praca-abcdef');
  });

  it('identifica pontos dentro e fora do polígono de entrega', () => {
    const polygon = delivery.zones[0].points!;
    expect(pointInsidePolygon([-23.55, -46.65], polygon)).toBe(true);
    expect(pointInsidePolygon([-23.7, -46.65], polygon)).toBe(false);
  });

  it('calcula a taxa no servidor e respeita o pedido mínimo da área', () => {
    expect(deliveryQuote(settings, delivery, 'delivery', 40, [-23.55, -46.65])).toMatchObject({
      fee: 8,
      minimumOrder: 35,
      zoneId: 'centro'
    });
    expect(deliveryQuote(settings, delivery, 'delivery', 25, [-23.55, -46.65])).toMatchObject({
      error: expect.stringContaining('35,00')
    });
  });

  it('recusa endereço fora da cobertura e permite retirada sem taxa', () => {
    expect(deliveryQuote(settings, delivery, 'delivery', 40, [-23.7, -46.65])).toEqual({
      error: 'Sinto muito, não entregamos na sua região'
    });
    expect(deliveryQuote(settings, delivery, 'pickup', 40)).toMatchObject({ fee: 0, minimumOrder: 20 });
  });

  it('raio geral: fora das regiões, quem está no raio da loja paga a taxa do raio', () => {
    const comRaio: StorefrontDelivery = {
      ...delivery,
      address: { center: [-23.55, -46.65] } as StorefrontDelivery['address'],
      maxRadiusKm: 20,
      radiusFee: 12
    };
    // Fora do Centro (~16 km ao sul), mas dentro dos 20 km.
    expect(deliveryQuote(settings, comRaio, 'delivery', 40, [-23.7, -46.65])).toEqual({
      fee: 12,
      minimumOrder: 20,
      zoneId: undefined
    });
    // Dentro do Centro, a região continua valendo.
    expect(deliveryQuote(settings, comRaio, 'delivery', 40, [-23.55, -46.65])).toMatchObject({
      fee: 8,
      zoneId: 'centro'
    });
    // Só com o raio, sem regiões, a loja também entrega.
    expect(deliveryQuote(settings, { ...comRaio, zones: [] }, 'delivery', 40, [-23.6, -46.65])).toMatchObject({
      fee: 12
    });
    // Longe demais: explica a distância.
    expect(deliveryQuote(settings, comRaio, 'delivery', 40, [-23.9, -46.65])).toEqual({
      error: 'Este endereço fica a 38,9 km da loja, e ela entrega até 20 km.'
    });
  });

  it('não oferece entrega sem uma área ativa cadastrada ou sem localização', () => {
    expect(deliveryQuote(settings, undefined, 'delivery', 40, [-23.55, -46.65])).toEqual({
      error: 'Sinto muito, não entregamos na sua região'
    });
    expect(deliveryQuote(settings, { ...delivery, zones: [] }, 'delivery', 40, [-23.55, -46.65])).toEqual({
      error: 'Sinto muito, não entregamos na sua região'
    });
    expect(deliveryQuote(settings, delivery, 'delivery', 40)).toEqual({
      error: 'Sinto muito, não entregamos na sua região'
    });
  });

  it('inicia o pedido mobile em preparo quando o aceite automático está ativo', () => {
    expect(initialStorefrontOrderStatus({ ...settings, autoAcceptOrders: true })).toBe('preparing');
    expect(initialStorefrontOrderStatus({ ...settings, autoAcceptOrders: false })).toBe('waiting');
  });
});

describe('disponibilidade rápida do cardápio', () => {
  const produto = (id: string, businessId = 'b', extra: Partial<MenuProduct> = {}) =>
    ({ id, businessId, name: id, description: '', category: 'X', price: 10, available: true, ...extra }) as MenuProduct;
  const produtos = [produto('a'), produto('b2', 'b', { soldOut: true }), produto('a', 'outra')];

  it('esgota e repõe só os produtos da loja, sem mexer no resto', () => {
    const esgotar = applyAvailability(produtos, 'b', ['a'], { soldOut: true });
    if ('status' in esgotar) throw new Error(esgotar.message);
    expect(esgotar.changed).toBe(1);
    expect(esgotar.products[0].soldOut).toBe(true);
    // O produto de mesmo id de outra loja fica como estava.
    expect(esgotar.products[2].soldOut).toBeUndefined();
    const repor = applyAvailability(esgotar.products, 'b', ['a', 'b2'], { soldOut: false });
    if ('status' in repor) throw new Error(repor.message);
    expect(repor.products.slice(0, 2).every((item) => !('soldOut' in item))).toBe(true);
  });

  it('pausa e ativa', () => {
    const pausar = applyAvailability(produtos, 'b', ['a'], { available: false });
    if ('status' in pausar) throw new Error(pausar.message);
    expect(pausar.products[0].available).toBe(false);
  });

  it('recusa pedido sem produto, sem mudança ou de produto de outra loja', () => {
    expect(applyAvailability(produtos, 'b', [], { soldOut: true })).toMatchObject({ status: 400 });
    expect(applyAvailability(produtos, 'b', ['a'], { nome: 'x' })).toMatchObject({ status: 400 });
    expect(applyAvailability(produtos, 'c', ['a'], { soldOut: true })).toMatchObject({ status: 404 });
  });
});

describe('aviso ao cliente na etapa pronto', () => {
  it('retirada avisa que está pronto; entrega espera sair para avisar; mesa não avisa', () => {
    expect(noticeStepFor({ status: 'ready', fulfillment: 'pickup' })).toBe('ready_for_pickup');
    expect(noticeStepFor({ status: 'ready', fulfillment: 'delivery' })).toBeNull();
    expect(noticeStepFor({ status: 'delivery', fulfillment: 'delivery' })).toBe('out_for_delivery');
    expect(noticeStepFor({ status: 'ready', fulfillment: 'table' })).toBeNull();
  });
});
