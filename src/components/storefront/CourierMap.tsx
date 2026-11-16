import { useEffect } from 'react';
import { CircleMarker, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import { divIcon, type LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LOCATION_STALE_MS } from '../../utils/rastreamento';

const courierIcon = divIcon({
  className: 'courier-map-pin',
  html: '<span aria-hidden="true">🛵</span>',
  iconSize: [36, 36],
  iconAnchor: [18, 18]
});

/** Mantém o entregador (e o destino, se houver) no quadro a cada atualização. */
function Follow({ courier, destination }: { courier: LatLngTuple; destination?: LatLngTuple }) {
  const map = useMap();
  useEffect(() => {
    if (destination) map.fitBounds([courier, destination], { padding: [40, 40], maxZoom: 16 });
    else map.setView(courier, Math.max(map.getZoom(), 15));
  }, [map, courier[0], courier[1], destination?.[0], destination?.[1]]);
  return null;
}

const minutesAgo = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));

/** Mapa do acompanhamento: onde está o entregador agora e o endereço de entrega. */
export function CourierMap({
  location,
  destination
}: {
  location: { latitude: number; longitude: number; at: string };
  destination?: { latitude?: number; longitude?: number };
}) {
  const courier: LatLngTuple = [location.latitude, location.longitude];
  const target: LatLngTuple | undefined =
    destination?.latitude && destination.longitude ? [destination.latitude, destination.longitude] : undefined;
  const stale = Date.now() - Date.parse(location.at) > LOCATION_STALE_MS;
  return (
    <section className="courier-map" aria-label="Onde está o entregador">
      <MapContainer center={courier} zoom={15} scrollWheelZoom={false} className="courier-map-canvas">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker position={courier} icon={courierIcon} />
        {target && <CircleMarker center={target} radius={9} pathOptions={{ color: '#4d6300', fillOpacity: 0.6 }} />}
        <Follow courier={courier} destination={target} />
      </MapContainer>
      <p className={stale ? 'is-stale' : ''}>
        {stale
          ? `Última posição do entregador há ${minutesAgo(location.at)} min.`
          : 'Entregador a caminho · posição ao vivo'}
      </p>
    </section>
  );
}
