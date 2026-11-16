import { describe, expect, it } from 'vitest';
import { distanceKm, kmLabel, nearbyDeliveries, validPoint } from './rastreamento';

const ponto = (latitude: number, longitude: number) => ({ latitude, longitude });

describe('entrega acompanhada', () => {
  it('distância em linha reta', () => {
    // Copacabana → Ipanema: cerca de 2,7 km.
    expect(distanceKm(ponto(-22.9711, -43.1822), ponto(-22.9838, -43.2049))).toBeCloseTo(2.7, 0);
    expect(kmLabel(0.42)).toBe('400 m');
    expect(kmLabel(1.26)).toBe('1,3 km');
  });

  it('posição válida', () => {
    expect(validPoint(ponto(-22.9, -43.2))).toBe(true);
    expect(validPoint(ponto(0, 0))).toBe(false);
    expect(validPoint(ponto(95, 10))).toBe(false);
    expect(validPoint({ latitude: Number.NaN, longitude: 1 })).toBe(false);
  });

  it('sugere só entregas ainda na loja, perto, do mais perto para o mais longe', () => {
    const pedido = (id: number, lat: number, extra: object = {}) => ({
      id,
      stage: 'preparing',
      fulfillment: 'delivery',
      deliveryAddress: ponto(lat, -43.2),
      ...extra
    });
    const este = pedido(1, -22.9);
    const lista = [
      este,
      pedido(2, -22.905), // ~0,55 km
      pedido(3, -22.91), // ~1,1 km
      pedido(4, -22.95), // ~5,5 km: longe
      pedido(5, -22.901, { stage: 'delivery' }), // já saiu
      pedido(6, -22.901, { fulfillment: 'pickup' }),
      pedido(7, -22.901, { cancelled: true }),
      { id: 8, stage: 'waiting', fulfillment: 'delivery' } // sem ponto no mapa
    ];
    expect(nearbyDeliveries(este, lista).map((item) => item.order.id)).toEqual([2, 3]);
    expect(nearbyDeliveries({ id: 9, stage: 'waiting', fulfillment: 'delivery' }, lista)).toEqual([]);
  });
});
