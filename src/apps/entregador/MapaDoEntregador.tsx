import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import { divIcon, latLngBounds, type LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Mapa do app do entregador: a posição dele (ponto pulsando) e, na entrega, a loja e o cliente. Carregado só
 * quando aparece (fica fora do pacote inicial do app).
 */

export type PontoNoMapa = { ponto: LatLngTuple; tipo: 'loja' | 'cliente' };

const SAO_PAULO: LatLngTuple = [-23.55, -46.63];
const icone = (classe: string, texto = '') =>
  divIcon({ className: `trb-pino ${classe}`, html: `<span>${texto}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] });
const EU = icone('is-eu');
const LOJA = icone('is-loja', 'L');
const CLIENTE = icone('is-cliente', 'C');

function Enquadrar({ pontos, seguir }: { pontos: LatLngTuple[]; seguir: boolean }) {
  const mapa = useMap();
  const chave = pontos.map((ponto) => `${ponto[0].toFixed(4)},${ponto[1].toFixed(4)}`).join('|');
  useEffect(() => {
    if (!pontos.length) return;
    if (pontos.length === 1) mapa.setView(pontos[0], seguir ? 16 : 15, { animate: true });
    else mapa.fitBounds(latLngBounds(pontos), { padding: [36, 36], maxZoom: 16 });
    // Só quando os pontos mudam de verdade (4 casas ≈ 10 m).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa, chave]);
  return null;
}

export default function MapaDoEntregador({
  eu,
  destinos = [],
  apagado = false
}: {
  eu?: LatLngTuple;
  destinos?: PontoNoMapa[];
  apagado?: boolean;
}) {
  const pontos = [...(eu ? [eu] : []), ...destinos.map((item) => item.ponto)];
  return (
    <div className={`trb-mapa ${apagado ? 'is-apagado' : ''}`}>
      <MapContainer
        center={pontos[0] ?? SAO_PAULO}
        zoom={pontos.length ? 15 : 11}
        zoomControl={false}
        attributionControl={false}
        className="trb-mapa-leaflet"
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Enquadrar pontos={pontos} seguir={!destinos.length} />
        {eu && <Marker position={eu} icon={EU} />}
        {destinos.map((item) => (
          <Marker key={item.tipo} position={item.ponto} icon={item.tipo === 'loja' ? LOJA : CLIENTE} />
        ))}
      </MapContainer>
      <span className="trb-mapa-credito">© OpenStreetMap</span>
    </div>
  );
}
