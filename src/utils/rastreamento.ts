/**
 * Entrega acompanhada: distância entre pontos, pedidos próximos para sair juntos e a validade da posição do
 * entregador que o cliente vê.
 */

export type Point = { latitude: number; longitude: number };

/** Distância em linha reta (km), pela fórmula de haversine. */
export function distanceKm(a: Point, b: Point) {
  const rad = (value: number) => (value * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const validPoint = (value: unknown): value is Point => {
  const point = value as Partial<Point> | null;
  return (
    typeof point?.latitude === 'number' &&
    typeof point.longitude === 'number' &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180 &&
    !(point.latitude === 0 && point.longitude === 0)
  );
};

/** Raio padrão para sugerir que dois pedidos saiam juntos. */
export const GROUP_RADIUS_KM = 2;

type Groupable = {
  id: number;
  stage: string;
  cancelled?: boolean;
  fulfillment?: string;
  deliveryAddress?: Partial<Point>;
  courierName?: string;
};

/**
 * Pedidos de entrega ainda na loja (aguardando ou em preparo) perto deste, do mais perto para o mais longe:
 * a loja pode mandar os dois com o mesmo entregador.
 */
export function nearbyDeliveries<T extends Groupable>(order: T, orders: T[], radiusKm = GROUP_RADIUS_KM) {
  const origin = order.deliveryAddress;
  if (!validPoint(origin)) return [];
  return orders
    .filter(
      (other) =>
        other.id !== order.id &&
        !other.cancelled &&
        other.fulfillment === 'delivery' &&
        (other.stage === 'waiting' || other.stage === 'preparing' || other.stage === 'ready') &&
        validPoint(other.deliveryAddress)
    )
    .map((other) => ({ order: other, km: distanceKm(origin, other.deliveryAddress as Point) }))
    .filter((item) => item.km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

/** Envio da posição: a cada 15 s no celular do entregador. */
export const LOCATION_INTERVAL_MS = 15_000;
/** Posição mais velha que isso não aparece como "ao vivo" para o cliente. */
export const LOCATION_STALE_MS = 3 * 60_000;
/** Posição mais velha que isso nem é mostrada. */
export const LOCATION_MAX_AGE_MS = 20 * 60_000;

export const kmLabel = (km: number) =>
  km < 1 ? `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m` : `${km.toFixed(1).replace('.', ',')} km`;
