import { describe, expect, it } from 'vitest';
import type { Business, StorefrontDelivery, StorefrontSettings } from '../../src/types';
import { deliveryQuote, initialStorefrontOrderStatus, pointInsidePolygon, publicSlug, validImage } from './storefront';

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
