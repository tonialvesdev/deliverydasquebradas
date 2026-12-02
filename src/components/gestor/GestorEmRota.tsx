import { Fragment, useEffect, useMemo, useState } from 'react';
import { CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { divIcon, latLngBounds, type LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api } from '../../services/api/client';
import { LOCATION_STALE_MS } from '../../utils/rastreamento';
import type { PdvOrder } from '../pdv/types';
import { mappedOrders, matchesRouteSearch, routeGroups, type CourierPin, type RouteGroup } from './gestor';

const courierIcon = divIcon({
  className: 'gestor-mapa-entregador',
  html: '<span aria-hidden="true">🛵</span>',
  iconSize: [34, 34],
  iconAnchor: [17, 17]
});
const storeIcon = divIcon({
  className: 'gestor-mapa-loja',
  html: '<span aria-hidden="true">🏪</span>',
  iconSize: [34, 34],
  iconAnchor: [17, 17]
});

const minutesAgo = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));

/** Enquadra a loja, os entregadores e os endereços sempre que a lista muda. */
function Fit({ points }: { points: LatLngTuple[] }) {
  const map = useMap();
  const key = points.map((point) => point.join(',')).join('|');
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView(points[0], 15);
    else map.fitBounds(latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/**
 * Em rota: mapa com a loja, os entregadores (posição ao vivo pelo link do entregador) e os endereços das entregas,
 * e a lista ao lado agrupada por entregador. A posição é atualizada a cada 20 segundos.
 */
export function GestorEmRota({
  orders,
  storeCenter,
  onOpenOrder
}: {
  orders: PdvOrder[];
  storeCenter?: [number, number];
  onOpenOrder: (id: number) => void;
}) {
  const [locations, setLocations] = useState<CourierPin[]>([]);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .courierLocations()
        .then((data) => active && setLocations(data))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const groups = useMemo(() => routeGroups(orders, locations), [orders, locations]);
  const visible = groups.filter(
    (group) =>
      matchesRouteSearch(group, undefined, query) ||
      group.orders.some((order) => matchesRouteSearch(group, order, query))
  );
  const shown: RouteGroup[] = focus ? visible.filter((group) => group.courierId === focus) : visible;
  const points: LatLngTuple[] = [
    ...(storeCenter ? [storeCenter as LatLngTuple] : []),
    ...shown.flatMap((group) => [
      ...(group.location ? [[group.location.latitude, group.location.longitude] as LatLngTuple] : []),
      ...mappedOrders(group).map(
        (order) => [order.deliveryAddress!.latitude!, order.deliveryAddress!.longitude!] as LatLngTuple
      )
    ])
  ];
  const total = groups.reduce((sum, group) => sum + group.orders.length, 0);

  return (
    <section className="gestor-rota" aria-label="Entregas em rota">
      <aside className="gestor-rota-lista">
        <div className="gestor-busca">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar cliente, pedido ou entregador"
            aria-label="Buscar entrega"
          />
        </div>
        <p className="gestor-rota-resumo">
          {total
            ? `${total} ${total === 1 ? 'entrega' : 'entregas'} em andamento`
            : 'Nenhuma entrega em andamento agora.'}
          {focus && (
            <button type="button" onClick={() => setFocus(null)}>
              Ver todos
            </button>
          )}
        </p>
        {visible.map((group) => (
          <section
            key={group.courierId || 'sem'}
            className={`gestor-rota-grupo${focus === group.courierId ? ' is-foco' : ''}`}
          >
            <button
              type="button"
              className="gestor-rota-entregador"
              onClick={() => setFocus(focus === group.courierId ? null : group.courierId)}
              disabled={!group.courierId}
            >
              <span aria-hidden="true">🛵</span>
              <span>
                <strong>{group.name}</strong>
                <small>
                  {group.location
                    ? Date.now() - Date.parse(group.location.at) > LOCATION_STALE_MS
                      ? `Última posição há ${minutesAgo(group.location.at)} min`
                      : 'Posição ao vivo'
                    : group.courierId
                      ? 'Sem posição: abra o link do entregador no celular dele'
                      : 'Escolha um entregador no pedido'}
                </small>
              </span>
            </button>
            <ul>
              {group.orders.map((order) => (
                <li key={order.id}>
                  <button type="button" onClick={() => onOpenOrder(order.id)}>
                    <strong>#{order.ticketNumber ?? order.id}</strong>
                    <span>
                      {order.customer}
                      <small>
                        {order.stage === 'ready' ? 'Pronto na loja' : 'Em rota'}
                        {order.deliveryAddress?.neighborhood ? ` · ${order.deliveryAddress.neighborhood}` : ''}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </aside>
      <div className="gestor-rota-mapa">
        {points.length ? (
          <MapContainer center={points[0]} zoom={14} className="gestor-mapa">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {storeCenter && (
              <Marker position={storeCenter} icon={storeIcon}>
                <Tooltip>Sua loja</Tooltip>
              </Marker>
            )}
            {shown.map((group) => (
              <Fragment key={group.courierId || 'sem'}>
                {group.location && (
                  <Marker position={[group.location.latitude, group.location.longitude]} icon={courierIcon}>
                    <Tooltip>{group.name}</Tooltip>
                  </Marker>
                )}
                {mappedOrders(group).map((order) => (
                  <CircleMarker
                    key={order.id}
                    center={[order.deliveryAddress!.latitude!, order.deliveryAddress!.longitude!]}
                    radius={9}
                    pathOptions={{ color: order.stage === 'ready' ? '#e8571c' : '#b80c00', fillOpacity: 0.7 }}
                    eventHandlers={{ click: () => onOpenOrder(order.id) }}
                  >
                    <Tooltip>
                      #{order.ticketNumber ?? order.id} · {order.customer}
                    </Tooltip>
                  </CircleMarker>
                ))}
              </Fragment>
            ))}
            <Fit points={points} />
          </MapContainer>
        ) : (
          <p className="gestor-vazio">
            Cadastre o endereço da loja em Áreas de entrega para ver o mapa. As entregas aparecem aqui quando saírem.
          </p>
        )}
      </div>
    </section>
  );
}
