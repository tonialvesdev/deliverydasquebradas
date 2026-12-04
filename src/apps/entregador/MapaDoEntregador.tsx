import { useEffect, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import { divIcon, latLngBounds, type LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MaplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// O desenho do mapa roda num worker: o arquivo vai junto no build com endereço próprio.
import enderecoDoWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { rotuloDoClima, type Clima } from '../../utils/climaDoEntregador';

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

/**
 * Mapa vetorial do OpenFreeMap (gratuito, sem chave, uso comercial liberado): ruas e nomes desenhados na resolução da
 * tela, com estilo próprio para a noite. Sem WebGL no aparelho, volta para as imagens do OpenStreetMap.
 */
const ESTILO_DIA = 'https://tiles.openfreemap.org/styles/liberty';
const ESTILO_NOITE = 'https://tiles.openfreemap.org/styles/dark';
const MAPA_RESERVA = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

setWorkerUrl(enderecoDoWorker);

const temWebGL = () => {
  try {
    const tela = document.createElement('canvas');
    return Boolean(tela.getContext('webgl2') ?? tela.getContext('webgl'));
  } catch {
    return false;
  }
};

type Camada = { id: string; type: string; paint?: Record<string, unknown> };
type Estilo = { layers: Camada[] };

/**
 * O estilo escuro do OpenFreeMap é quase preto (ruas e nomes somem). À noite as cores são trocadas por um azul-escuro
 * com ruas e nomes claros, para ler com uma olhada no trânsito.
 */
function clarearNoite(estilo: Estilo): Estilo {
  const layers = estilo.layers.map((camada) => {
    const paint = { ...camada.paint };
    const id = camada.id;
    if (camada.type === 'background') paint['background-color'] = '#121826';
    else if (camada.type === 'fill' && /water/.test(id)) paint['fill-color'] = '#0c2238';
    else if (camada.type === 'fill' && /park|landcover|landuse/.test(id)) paint['fill-color'] = '#16211f';
    else if (camada.type === 'fill' && /building/.test(id)) paint['fill-color'] = '#1b2232';
    else if (camada.type === 'line' && /motorway|trunk|primary/.test(id)) paint['line-color'] = '#8a7442';
    else if (camada.type === 'line' && /highway|road|street|path|bridge|tunnel/.test(id)) paint['line-color'] = '#46526a';
    else if (camada.type === 'symbol' && 'text-color' in paint) {
      paint['text-color'] = '#dfe5f0';
      paint['text-halo-color'] = '#0b0f17';
      paint['text-halo-width'] = 1.5;
    }
    return { ...camada, paint };
  });
  return { ...estilo, layers };
}

let estiloDaNoite: Promise<Estilo> | undefined;
const carregarNoite = () =>
  (estiloDaNoite ??= fetch(ESTILO_NOITE)
    .then((resposta) => (resposta.ok ? (resposta.json() as Promise<Estilo>) : Promise.reject(new Error('estilo'))))
    .then(clarearNoite));

function CamadaVetorial({ noite, aoFalhar }: { noite: boolean; aoFalhar: () => void }) {
  const mapa = useMap();
  const [estilo, setEstilo] = useState<string | Estilo | null>(noite ? null : ESTILO_DIA);
  useEffect(() => {
    if (!noite) {
      setEstilo(ESTILO_DIA);
      return;
    }
    let ativo = true;
    setEstilo(null);
    carregarNoite()
      .then((pronto) => ativo && setEstilo(pronto))
      .catch(() => {
        estiloDaNoite = undefined;
        if (ativo) aoFalhar();
      });
    return () => {
      ativo = false;
    };
  }, [noite, aoFalhar]);
  useEffect(() => {
    if (!estilo) return;
    // O tipo do estilo do MapLibre é bem maior; aqui só trocamos cores de um estilo válido baixado do OpenFreeMap.
    const camada = new MaplibreGL({ style: estilo as never, attributionControl: false });
    camada.addTo(mapa);
    // Erro antes de o mapa carregar (estilo fora do ar, aparelho sem suporte): fica com as imagens do OpenStreetMap.
    // Depois de carregado, um pedaço que falhe não derruba o mapa.
    const gl = camada.getMaplibreMap();
    const falhou = () => aoFalhar();
    gl.on('error', falhou);
    gl.once('load', () => gl.off('error', falhou));
    return () => {
      camada.remove();
    };
  }, [mapa, estilo, aoFalhar]);
  return null;
}

export default function MapaDoEntregador({
  eu,
  destinos = [],
  apagado = false,
  noite = false,
  clima
}: {
  eu?: LatLngTuple;
  destinos?: PontoNoMapa[];
  apagado?: boolean;
  noite?: boolean;
  /** Tempo agora: chuva, nuvens ou sol por cima do mapa, e o selo com o aviso. */
  clima?: Clima | null;
}) {
  const pontos = [...(eu ? [eu] : []), ...destinos.map((item) => item.ponto)];
  const [vetorial, setVetorial] = useState(temWebGL);
  const [aoFalhar] = useState(() => () => setVetorial(false));
  return (
    <div
      className={`trb-mapa ${vetorial ? 'is-vetorial' : ''} ${apagado ? 'is-apagado' : ''} ${noite ? 'is-noite' : ''} ${clima ? `is-${clima.tipo}` : ''}`}
    >
      <MapContainer
        center={pontos[0] ?? SAO_PAULO}
        zoom={pontos.length ? 15 : 11}
        zoomControl={false}
        attributionControl={false}
        className="trb-mapa-leaflet"
      >
        {vetorial ? <CamadaVetorial noite={noite} aoFalhar={aoFalhar} /> : <TileLayer url={MAPA_RESERVA} />}
        <Enquadrar pontos={pontos} seguir={!destinos.length} />
        {eu && <Marker position={eu} icon={EU} />}
        {destinos.map((item) => (
          <Marker key={item.tipo} position={item.ponto} icon={item.tipo === 'loja' ? LOJA : CLIENTE} />
        ))}
      </MapContainer>
      {/* Camadas do tempo (só enfeite; não atrapalham o toque no mapa). */}
      <span className="trb-tempo-nuvens" aria-hidden="true" />
      <span className="trb-tempo-chuva" aria-hidden="true" />
      <span className="trb-tempo-sol" aria-hidden="true" />
      {clima && !apagado && <span className="trb-selo-clima">{rotuloDoClima(clima)}</span>}
      <span className="trb-mapa-credito">{vetorial ? 'OpenFreeMap · © OpenStreetMap' : '© OpenStreetMap'}</span>
    </div>
  );
}
