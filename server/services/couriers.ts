import type { Courier, CourierVehicle, StorefrontOrder } from '../../src/types';
import { LOCATION_MAX_AGE_MS } from '../../src/utils/rastreamento';
import { mutateCollection, readCollectionBy } from '../database/repository';

const VEHICLES: CourierVehicle[] = ['moto', 'bike', 'carro', 'outro'];
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const cents = (value: number) => Math.round(value * 100) / 100;

export type CourierFields = Pick<Courier, 'name' | 'phone' | 'vehicle' | 'paymentPerDelivery' | 'active'>;

/** Cadastro do entregador enviado pelo painel. */
export function parseCourier(body: unknown): { value: CourierFields } | { error: string } {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const name = text(input.name, 80);
  if (name.length < 2) return { error: 'Informe o nome do entregador.' };
  const phone = text(input.phone, 24);
  const phoneDigits = phone.replace(/\D/g, '');
  if (phone && (phoneDigits.length < 10 || phoneDigits.length > 15))
    return { error: 'Informe um telefone válido com DDD.' };
  const vehicle = VEHICLES.includes(input.vehicle as CourierVehicle) ? (input.vehicle as CourierVehicle) : 'moto';
  const payment =
    typeof input.paymentPerDelivery === 'number' && Number.isFinite(input.paymentPerDelivery)
      ? input.paymentPerDelivery
      : 0;
  if (payment < 0 || payment > 1000) return { error: 'Valor por entrega inválido.' };
  return { value: { name, phone, vehicle, paymentPerDelivery: cents(payment), active: input.active !== false } };
}

/** O entregador está de folga neste dia (AAAA-MM-DD, Brasília)? */
export const isDayOff = (courier: Pick<Courier, 'dayOff'>, day: string) => courier.dayOff === day;

/** Minutos entre sair para a entrega e ser entregue (pela linha do tempo do pedido), ou null sem os dois horários. */
export function deliveryMinutes(order: StorefrontOrder) {
  const steps = order.statusHistory ?? [];
  const out = [...steps].reverse().find((step) => step.status === 'delivery')?.at;
  const done = order.deliveredAt ?? [...steps].reverse().find((step) => step.status === 'finished')?.at;
  if (!out || !done) return null;
  const minutes = (Date.parse(done) - Date.parse(out)) / 60_000;
  return Number.isFinite(minutes) && minutes >= 0 && minutes < 24 * 60 ? minutes : null;
}

export type CourierReportRow = {
  courierId: string;
  name: string;
  deliveries: number;
  /** Tempo médio (min) entre sair da loja e entregar; null sem entregas com os dois horários. */
  averageMinutes: number | null;
  /** Taxas de entrega cobradas dos clientes nesses pedidos. */
  deliveryFees: number;
  /** Valor dos pedidos entregues (com a taxa). */
  ordersTotal: number;
  /** A pagar ao entregador: o repasse gravado em cada pedido (ou, nos antigos, o valor por entrega do cadastro). */
  payout: number;
};

export type CourierReport = { rows: CourierReportRow[]; unassigned: number };

/**
 * Entregas por entregador no período [from, to). Considera pedidos de entrega não
 * cancelados; os sem entregador aparecem só como contagem, para a loja conferir.
 */
export function courierReport(orders: StorefrontOrder[], couriers: Courier[], from: Date, to: Date): CourierReport {
  const inPeriod = orders.filter((order) => {
    const created = new Date(order.createdAt);
    return order.fulfillment === 'delivery' && order.status !== 'cancelled' && created >= from && created < to;
  });
  const rows = new Map<string, CourierReportRow>();
  const times = new Map<string, number[]>();
  for (const order of inPeriod) {
    if (!order.courierId) continue;
    const courier = couriers.find((item) => item.id === order.courierId);
    const row = rows.get(order.courierId) ?? {
      courierId: order.courierId,
      name: courier?.name ?? order.courierName ?? 'Entregador removido',
      deliveries: 0,
      averageMinutes: null,
      deliveryFees: 0,
      ordersTotal: 0,
      payout: 0
    };
    row.deliveries += 1;
    row.deliveryFees = cents(row.deliveryFees + order.deliveryFee);
    row.ordersTotal = cents(row.ordersTotal + order.total);
    row.payout = cents(row.payout + (order.courierPayout ?? courier?.paymentPerDelivery ?? 0));
    const minutes = deliveryMinutes(order);
    if (minutes !== null) times.set(order.courierId, [...(times.get(order.courierId) ?? []), minutes]);
    rows.set(order.courierId, row);
  }
  for (const [id, list] of times) {
    const row = rows.get(id);
    if (row) row.averageMinutes = Math.round(list.reduce((sum, value) => sum + value, 0) / list.length);
  }
  return {
    rows: [...rows.values()].sort((a, b) => b.deliveries - a.deliveries || a.name.localeCompare(b.name)),
    unassigned: inPeriod.filter((order) => !order.courierId).length
  };
}

/* ---------- posição do entregador em rota ---------- */

export const LOCATIONS = 'courier-locations';
export type CourierLocation = {
  id: string;
  businessId: string;
  courierId: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
  at: string;
};

export const forgetLocation = (courierId: string) =>
  mutateCollection<CourierLocation, true>(LOCATIONS, (items) =>
    items.some((item) => item.id === courierId)
      ? { items: items.filter((item) => item.id !== courierId), result: true }
      : null
  );

/** Posição do entregador para o cliente de um pedido em rota (nunca de pedido entregue ou de outra etapa). */
export async function courierLocationFor(order: StorefrontOrder, now = Date.now()) {
  if (order.status !== 'delivery' || order.fulfillment !== 'delivery' || !order.courierId) return undefined;
  const [location] = await readCollectionBy<CourierLocation>(LOCATIONS, 'id', order.courierId);
  if (!location || location.businessId !== order.businessId || now - Date.parse(location.at) > LOCATION_MAX_AGE_MS)
    return undefined;
  return { latitude: location.latitude, longitude: location.longitude, at: location.at };
}

/** Entregadores da loja com posição recente (mapa "Em rota" do gestor de pedidos). */
export async function storeCourierLocations(businessId: string, now = Date.now()) {
  const [locations, couriers] = await Promise.all([
    readCollectionBy<CourierLocation>(LOCATIONS, 'businessId', businessId),
    readCollectionBy<Courier>('couriers', 'businessId', businessId)
  ]);
  const names = new Map(couriers.map((courier) => [courier.id, courier.name]));
  return locations
    .filter((location) => names.has(location.courierId) && now - Date.parse(location.at) <= LOCATION_MAX_AGE_MS)
    .map((location) => ({
      courierId: location.courierId,
      name: names.get(location.courierId)!,
      latitude: location.latitude,
      longitude: location.longitude,
      at: location.at
    }));
}
