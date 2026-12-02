import { useEffect, useMemo, useState } from 'react';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents
} from 'react-leaflet';
import { divIcon } from 'leaflet';
import type { LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api } from '../../services/api/client';
import type { DeliveryZone, StoreAddress } from '../../types';
import { Icon } from '../Icon';
import { saveStoredValue } from '../pdv/storage';

type CepResponse = {
  cep: string;
  state: string;
  city: string;
  neighborhood: string;
  street: string;
  location?: { coordinates?: { latitude?: string; longitude?: string } };
};

const DEFAULT_CENTER: LatLngTuple = [-23.55052, -46.633308];
const ZONE_COLORS = ['#b80c00', '#2f9e5b', '#6b6b6b', '#f59e0b'];
const STORE_ICON = divIcon({
  className: 'store-map-marker',
  html: '<span aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><path d="M4 9.5 5.5 4h13L20 9.5M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12.5V20h13v-7.5"/></svg></span>',
  iconSize: [38, 42],
  iconAnchor: [19, 38]
});
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const storageKey = (businessId: string) => `deliverydq_delivery_areas_${businessId}`;
const addressStorageKey = (businessId: string) => `deliverydq_store_address_${businessId}`;

function loadZones(businessId: string): DeliveryZone[] {
  try {
    const saved = window.localStorage.getItem(storageKey(businessId));
    return saved ? (JSON.parse(saved) as DeliveryZone[]) : [];
  } catch {
    return [];
  }
}

function loadStoreAddress(businessId: string): StoreAddress | null {
  try {
    const saved = window.localStorage.getItem(addressStorageKey(businessId));
    return saved ? (JSON.parse(saved) as StoreAddress) : null;
  } catch {
    return null;
  }
}

function MapCenter({ center }: { center: LatLngTuple }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, 15, { animate: true });
  }, [center, map]);
  return null;
}

function MapPicker({ disabled, onPick }: { disabled: boolean; onPick: (position: LatLngTuple) => void }) {
  useMapEvents({
    click: ({ latlng }) => {
      if (!disabled) onPick([latlng.lat, latlng.lng]);
    }
  });
  return null;
}

function PolygonDrawingEvents({
  active,
  points,
  onAddPoint,
  onMove,
  onFinish,
  onNearStart
}: {
  active: boolean;
  points: LatLngTuple[];
  onAddPoint: (position: LatLngTuple) => void;
  onMove: (position: LatLngTuple) => void;
  onFinish: () => void;
  onNearStart: (near: boolean) => void;
}) {
  const map = useMapEvents({
    click: ({ latlng }) => {
      if (!active) return;
      const position: LatLngTuple = [latlng.lat, latlng.lng];
      const closesArea =
        points.length >= 3 &&
        map.latLngToContainerPoint(latlng).distanceTo(map.latLngToContainerPoint(points[0])) <= 20;
      if (closesArea) onFinish();
      else onAddPoint(position);
    },
    mousemove: ({ latlng }) => {
      if (!active) return;
      const nearStart =
        points.length >= 3 &&
        map.latLngToContainerPoint(latlng).distanceTo(map.latLngToContainerPoint(points[0])) <= 20;
      onNearStart(nearStart);
      onMove(nearStart ? points[0] : [latlng.lat, latlng.lng]);
    }
  });
  useEffect(() => {
    const container = map.getContainer();
    container.classList.toggle('is-drawing-area', active);
    return () => container.classList.remove('is-drawing-area');
  }, [active, map]);
  return null;
}

type ZoneEdit = { id: string; name: string; fee: string; minimumOrder: string; priority: string };

/** Número digitado no jeito brasileiro (1.234,5). NaN quando não é um número válido. */
const decimal = (value: string) => {
  const parsed = Number(value.trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : NaN;
};
const brNumber = (value: number) => String(value).replace('.', ',');

export function DeliveryAreasPanel({ businessId, location }: { businessId: string; location: string }) {
  const [zones, setZones] = useState<DeliveryZone[]>(() => loadZones(businessId));
  const [storeAddress, setStoreAddress] = useState<StoreAddress | null>(() => loadStoreAddress(businessId));
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [center, setCenter] = useState<LatLngTuple | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [drawingPoints, setDrawingPoints] = useState<LatLngTuple[]>([]);
  const [drawingCursor, setDrawingCursor] = useState<LatLngTuple | null>(null);
  const [nearDrawingStart, setNearDrawingStart] = useState(false);
  const [draftPolygon, setDraftPolygon] = useState<LatLngTuple[] | null>(null);
  const [cep, setCep] = useState(storeAddress?.cep ?? '');
  const [street, setStreet] = useState(storeAddress?.street ?? '');
  const [number, setNumber] = useState(storeAddress?.number ?? '');
  const [complement, setComplement] = useState(storeAddress?.complement ?? '');
  const [neighborhood, setNeighborhood] = useState(storeAddress?.neighborhood ?? '');
  const [city, setCity] = useState(storeAddress?.city ?? '');
  const [state, setState] = useState(storeAddress?.state ?? '');
  const [addressCenter, setAddressCenter] = useState<LatLngTuple | null>(() => storeAddress?.center ?? null);
  // Vindo de Conta → "Alterar endereço" (?endereco=1), o cartão do endereço já abre.
  // Até o servidor responder, só abre com o "Alterar endereço" da Conta; depois, abre se a loja não tem endereço.
  const [addressOpen, setAddressOpen] = useState(
    () => new URLSearchParams(window.location.search).get('endereco') === '1'
  );
  const [addressManuallyAdjusted, setAddressManuallyAdjusted] = useState(false);
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressMessage, setAddressMessage] = useState(
    storeAddress
      ? storeAddress.geocodingPrecision
        ? 'Endereço cadastrado e definido como origem do mapa.'
        : 'Atualize este endereço para corrigir a localização pelo número.'
      : 'Informe o CEP para localizar a loja.'
  );
  const [name, setName] = useState('');
  const [fee, setFee] = useState(5);
  const [minimumOrder, setMinimumOrder] = useState(0);
  const [priority, setPriority] = useState(0);
  const [message, setMessage] = useState('Use o lápis para desenhar a nova área no mapa.');
  // Raio geral: fora das regiões, quem está até este raio da loja paga a taxa do raio.
  const [radiusKm, setRadiusKm] = useState(0);
  const [radiusFee, setRadiusFee] = useState(0);
  const [radiusDraft, setRadiusDraft] = useState({ km: '0', fee: '0' });
  const [radiusMessage, setRadiusMessage] = useState('');
  // Edição de uma região já criada.
  const [zoneEdit, setZoneEdit] = useState<ZoneEdit | null>(null);

  useEffect(() => {
    let active = true;
    const localZones = loadZones(businessId);
    const localAddress = loadStoreAddress(businessId);
    api
      .storefrontAdmin()
      .then(async ({ delivery }) => {
        if (!active) return;
        if (delivery) {
          setZones(delivery.zones);
          setRadiusKm(delivery.maxRadiusKm ?? 0);
          setRadiusFee(delivery.radiusFee ?? 0);
          setRadiusDraft({ km: brNumber(delivery.maxRadiusKm ?? 0), fee: brNumber(delivery.radiusFee ?? 0) });
          setStoreAddress(delivery.address);
          // O cartão e a mensagem seguem o endereço salvo no servidor (não a cópia deste aparelho, que pode
          // estar vazia): com endereço cadastrado, o cartão fica fechado e o mapa já mostra a loja e as áreas.
          const fromAccount = new URLSearchParams(window.location.search).get('endereco') === '1';
          setAddressOpen(fromAccount || !delivery.address);
          setAddressMessage(
            !delivery.address
              ? 'Informe o CEP para localizar a loja.'
              : delivery.address.geocodingPrecision === 'street'
                ? 'O ponto da loja foi achado pela rua (o número não consta no mapa). Se o pino estiver fora do lugar, clique no ponto exato e salve.'
                : 'Endereço cadastrado e definido como origem do mapa.'
          );
          if (delivery.address) saveStoredValue(addressStorageKey(businessId), delivery.address);
          if (delivery.address) {
            setCep(delivery.address.cep);
            setStreet(delivery.address.street);
            setNumber(delivery.address.number);
            setComplement(delivery.address.complement);
            setNeighborhood(delivery.address.neighborhood);
            setCity(delivery.address.city);
            setState(delivery.address.state);
            setAddressCenter(delivery.address.center);
          }
          return;
        }
        if (localZones.length || localAddress)
          await api.saveStorefrontDelivery({ zones: localZones, address: localAddress });
      })
      .catch((error) => {
        if (active)
          setMessage(error instanceof Error ? error.message : 'Não foi possível sincronizar as áreas de entrega.');
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  const activeZones = useMemo(() => zones.filter((zone) => zone.active).length, [zones]);
  const mapCenter = addressCenter ?? storeAddress?.center ?? DEFAULT_CENTER;
  const storeAddressLabel = storeAddress
    ? `${storeAddress.street}, ${storeAddress.number}${storeAddress.complement ? ` · ${storeAddress.complement}` : ''} · ${storeAddress.city}/${storeAddress.state}`
    : location || 'Cadastre o endereço da loja';

  const saveRadius = async () => {
    const km = decimal(radiusDraft.km);
    const taxa = decimal(radiusDraft.fee);
    if (Number.isNaN(km) || km > 50) return setRadiusMessage('Informe um raio entre 0 e 50 km.');
    if (Number.isNaN(taxa)) return setRadiusMessage('Informe a taxa do raio.');
    if (km > 0 && !storeAddress) return setRadiusMessage('Cadastre o endereço da loja antes: o raio começa nela.');
    try {
      const saved = await api.saveStorefrontDelivery({
        zones,
        address: storeAddress,
        maxRadiusKm: km,
        radiusFee: taxa
      });
      setRadiusKm(saved.maxRadiusKm ?? 0);
      setRadiusFee(saved.radiusFee ?? 0);
      setRadiusMessage(
        (saved.maxRadiusKm ?? 0) > 0
          ? `Raio salvo: até ${brNumber(saved.maxRadiusKm ?? 0)} km da loja, com taxa de ${money(saved.radiusFee ?? 0)} fora das regiões.`
          : 'Raio desligado: a loja entrega só nas regiões desenhadas.'
      );
    } catch (error) {
      setRadiusMessage(error instanceof Error ? error.message : 'Não foi possível salvar o raio.');
    }
  };

  const openZoneEdit = (zone: DeliveryZone) =>
    setZoneEdit({
      id: zone.id,
      name: zone.name,
      fee: brNumber(zone.fee),
      minimumOrder: brNumber(zone.minimumOrder),
      priority: String(zone.priority ?? 0)
    });

  const saveZoneEdit = () => {
    if (!zoneEdit) return;
    const taxa = decimal(zoneEdit.fee);
    const minimo = decimal(zoneEdit.minimumOrder);
    const prioridade = Number(zoneEdit.priority);
    if (!zoneEdit.name.trim()) return setMessage('Informe o nome da região.');
    if (Number.isNaN(taxa) || Number.isNaN(minimo)) return setMessage('Confira a taxa e o pedido mínimo.');
    if (!Number.isInteger(prioridade) || prioridade < 0 || prioridade > 99)
      return setMessage('A prioridade vai de 0 a 99.');
    saveZones(
      zones.map((zone) =>
        zone.id === zoneEdit.id
          ? { ...zone, name: zoneEdit.name.trim(), fee: taxa, minimumOrder: minimo, priority: prioridade }
          : zone
      )
    );
    setMessage(`Região “${zoneEdit.name.trim()}” atualizada.`);
    setZoneEdit(null);
  };

  const saveZones = (next: DeliveryZone[]) => {
    setZones(next);
    saveStoredValue(storageKey(businessId), next);
    void api
      .saveStorefrontDelivery({ zones: next, address: storeAddress })
      .catch((error) =>
        setMessage(error instanceof Error ? error.message : 'Não foi possível publicar as áreas de entrega.')
      );
  };

  // Vindo de Conta → "Alterar endereço": rola até o cartão do endereço.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('endereco') !== '1') return;
    const timer = window.setTimeout(
      () => document.getElementById('endereco-da-loja')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      400
    );
    return () => window.clearTimeout(timer);
  }, []);

  // Ponto exato pelo Google Maps: o mapa gratuito às vezes acha a rua, mas não o lugar certo da loja.
  const [mapLink, setMapLink] = useState('');
  const applyMapLink = async () => {
    if (!mapLink.trim()) return setAddressMessage('Cole o link do Google Maps ou as coordenadas da loja.');
    setAddressLoading(true);
    try {
      const point = await api.pointFromMapLink(mapLink.trim());
      setAddressCenter([point.latitude, point.longitude]);
      setAddressManuallyAdjusted(true);
      setMapLink('');
      setAddressMessage('Ponto do Google Maps colocado no mapa. Confira o pino e clique em salvar o endereço.');
    } catch (error) {
      setAddressMessage(error instanceof Error ? error.message : 'Não foi possível ler esse link.');
    } finally {
      setAddressLoading(false);
    }
  };

  const searchCep = async () => {
    const normalizedCep = cep.replace(/\D/g, '');
    if (normalizedCep.length !== 8) return setAddressMessage('Informe um CEP com 8 números.');
    setAddressLoading(true);
    setAddressMessage('Localizando endereço...');
    try {
      const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${normalizedCep}`);
      if (!response.ok)
        throw new Error(response.status === 404 ? 'CEP não encontrado.' : 'Não foi possível consultar o CEP.');
      const result = (await response.json()) as CepResponse;
      setCep(result.cep);
      // CEP de cidade pequena pode vir sem rua: mantém o que a pessoa já digitou.
      if (result.street) setStreet(result.street);
      if (result.neighborhood) setNeighborhood(result.neighborhood);
      setCity(result.city || '');
      setState(result.state || '');
      setAddressManuallyAdjusted(false);
      // O ponto vem da rua e do número ao salvar. A coordenada do CEP não é usada: para muitos CEPs ela é o
      // centro da cidade (no Rio, o Centro), e o pino da loja iria para o lugar errado.
      setAddressMessage('Endereço localizado. Confira a rua, informe o número e confirme o cadastro.');
    } catch (error) {
      setAddressMessage(error instanceof Error ? error.message : 'Não foi possível consultar o CEP.');
    } finally {
      setAddressLoading(false);
    }
  };

  const saveStoreAddress = async () => {
    if (!street.trim() || !number.trim() || !city.trim() || !state.trim())
      return setAddressMessage('Preencha rua, número, cidade e estado.');
    setAddressLoading(true);
    setAddressMessage(addressManuallyAdjusted ? 'Salvando o ponto ajustado...' : 'Localizando rua e número...');
    try {
      let finalCenter = addressCenter;
      let precision: 'house' | 'street' | 'manual' = 'manual';
      if (!addressManuallyAdjusted || !finalCenter) {
        try {
          const result = await api.geocodeAddress({
            cep,
            street: street.trim(),
            number: number.trim(),
            neighborhood: neighborhood.trim(),
            city: city.trim(),
            state: state.trim()
          });
          finalCenter = [result.latitude, result.longitude];
          precision = result.precision;
        } catch (error) {
          // O mapa não achou a rua: com o ponto do CEP, salva assim e pede para conferir no mapa.
          if (!finalCenter) throw error;
          precision = 'street';
        }
      }
      const nextAddress: StoreAddress = {
        cep: cep.replace(/\D/g, ''),
        street: street.trim(),
        number: number.trim(),
        complement: complement.trim(),
        neighborhood: neighborhood.trim(),
        city: city.trim(),
        state: state.trim().toUpperCase(),
        center: [finalCenter[0], finalCenter[1]],
        geocodingPrecision: precision
      };
      setStoreAddress(nextAddress);
      setAddressCenter(finalCenter);
      saveStoredValue(addressStorageKey(businessId), nextAddress);
      await api.saveStorefrontDelivery({ zones, address: nextAddress });
      if (precision === 'street') {
        setAddressMessage('A rua foi localizada, mas o número não consta no mapa. Clique no ponto exato para ajustar.');
        setAddressOpen(true);
      } else {
        setAddressMessage(
          precision === 'manual'
            ? 'Ponto manual salvo como origem do mapa.'
            : 'Endereço exato cadastrado como origem do mapa.'
        );
        setAddressOpen(false);
      }
    } catch (error) {
      setAddressMessage(
        `${error instanceof Error ? error.message : 'Endereço não localizado.'} Clique no mapa para ajustar manualmente.`
      );
      setAddressOpen(true);
    } finally {
      setAddressLoading(false);
    }
  };

  const addZone = () => {
    if (!center || !draftPolygon) return setMessage('Use o lápis e desenhe uma área com pelo menos três pontos.');
    if (!name.trim()) return setMessage('Informe um nome para a área.');
    const zone: DeliveryZone = {
      id: crypto.randomUUID(),
      name: name.trim(),
      center: [center[0], center[1]],
      radiusKm: 0,
      fee: Math.max(0, fee),
      minimumOrder: Math.max(0, minimumOrder),
      active: true,
      color: ZONE_COLORS[zones.length % ZONE_COLORS.length],
      points: draftPolygon.map((point) => [point[0], point[1]]),
      priority: Math.min(99, Math.max(0, Math.round(priority) || 0))
    };
    saveZones([...zones, zone]);
    setSelectedZoneId(zone.id);
    setDrawing(false);
    setDrawingPoints([]);
    setDrawingCursor(null);
    setNearDrawingStart(false);
    setCenter(null);
    setDraftPolygon(null);
    setName('');
    setPriority(0);
    setMessage(`Área “${zone.name}” criada com sucesso.`);
  };

  const startDrawing = () => {
    setAddressOpen(false);
    setCenter(null);
    setDraftPolygon(null);
    setDrawingPoints([]);
    setDrawingCursor(null);
    setNearDrawingStart(false);
    setDrawing(true);
    setMessage('Clique no mapa para criar os pontos da área personalizada.');
  };

  const cancelDrawing = () => {
    setDrawing(false);
    setDrawingPoints([]);
    setDrawingCursor(null);
    setNearDrawingStart(false);
    setDraftPolygon(null);
    setCenter(null);
    setMessage('Desenho cancelado. Use o lápis para começar novamente.');
  };

  const finishDrawing = () => {
    if (drawingPoints.length < 3) return setMessage('Adicione pelo menos três pontos para fechar a área.');
    const polygon = [...drawingPoints];
    const polygonCenter: LatLngTuple = [
      polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length,
      polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length
    ];
    setDraftPolygon(polygon);
    setCenter(polygonCenter);
    setDrawing(false);
    setDrawingPoints([]);
    setDrawingCursor(null);
    setNearDrawingStart(false);
    setMessage('Área fechada. Informe o nome, a taxa de entrega e o pedido mínimo.');
  };

  const toggleZone = (id: string) =>
    saveZones(zones.map((zone) => (zone.id === id ? { ...zone, active: !zone.active } : zone)));
  const removeZone = (id: string) => {
    saveZones(zones.filter((zone) => zone.id !== id));
    if (selectedZoneId === id) setSelectedZoneId(null);
  };

  return (
    <section className="delivery-areas-panel">
      <header className="delivery-areas-header">
        <div>
          <p className="eyebrow">Logística</p>
          <h1>Áreas de entrega</h1>
          <span>Defina alcance, taxa e pedido mínimo para cada região.</span>
        </div>
        <div className="delivery-areas-summary">
          <strong>{activeZones}</strong>
          <span>{activeZones === 1 ? 'área ativa' : 'áreas ativas'}</span>
        </div>
      </header>

      <div className="delivery-areas-workspace">
        <div className="delivery-map-card">
          <div className="delivery-map-toolbar">
            <div>
              <strong>Mapa de atendimento</strong>
              <span>{storeAddressLabel}</span>
            </div>
            <small>{drawing ? 'Clique para adicionar os pontos' : 'Use o lápis para desenhar uma área'}</small>
          </div>
          <div className={`delivery-drawing-tools ${drawing ? 'is-active' : ''}`}>
            <button
              type="button"
              className="delivery-pencil"
              onClick={() => (drawing ? cancelDrawing() : startDrawing())}
              aria-pressed={drawing}
              aria-label={drawing ? 'Cancelar desenho da área' : 'Desenhar área personalizada'}
              title="Desenhar área personalizada"
            >
              <span aria-hidden="true">
                <Icon name="pencil" />
              </span>
            </button>
            {drawing && (
              <div className="delivery-drawing-actions">
                <span>
                  {drawingPoints.length} {drawingPoints.length === 1 ? 'ponto' : 'pontos'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDrawingPoints((points) => points.slice(0, -1));
                    setNearDrawingStart(false);
                  }}
                  disabled={!drawingPoints.length}
                >
                  Desfazer
                </button>
              </div>
            )}
          </div>
          <MapContainer
            center={mapCenter}
            zoom={storeAddress ? 15 : 12}
            scrollWheelZoom
            className="delivery-map"
            aria-label="Mapa das áreas de entrega"
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <MapPicker
              disabled={drawing || !addressOpen}
              onPick={(position) => {
                setAddressCenter(position);
                setAddressManuallyAdjusted(true);
                setAddressMessage('Ponto da loja ajustado manualmente. Confirme o cadastro do endereço.');
              }}
            />
            <PolygonDrawingEvents
              active={drawing}
              points={drawingPoints}
              onAddPoint={(position) => setDrawingPoints((points) => [...points, position])}
              onMove={setDrawingCursor}
              onFinish={finishDrawing}
              onNearStart={setNearDrawingStart}
            />
            <MapCenter center={mapCenter} />
            {storeAddress && radiusKm > 0 && (
              <Circle
                center={storeAddress.center}
                radius={radiusKm * 1000}
                pathOptions={{ color: '#e8571c', fillColor: '#e8571c', fillOpacity: 0.05, dashArray: '8 8', weight: 2 }}
              >
                <Tooltip sticky>
                  Raio geral · até {brNumber(radiusKm)} km · {money(radiusFee)}
                </Tooltip>
              </Circle>
            )}
            {storeAddress && (
              <Marker position={storeAddress.center} icon={STORE_ICON}>
                <Tooltip direction="top" offset={[0, -34]}>
                  Loja
                </Tooltip>
              </Marker>
            )}
            {zones.map((zone) =>
              zone.points?.length ? (
                <Polygon
                  key={zone.id}
                  positions={zone.points}
                  pathOptions={{
                    color: zone.color,
                    fillColor: zone.color,
                    fillOpacity: zone.active ? 0.18 : 0.04,
                    opacity: zone.active ? 0.9 : 0.35,
                    weight: selectedZoneId === zone.id ? 4 : 2
                  }}
                  eventHandlers={{ click: () => setSelectedZoneId(zone.id) }}
                >
                  <Tooltip sticky>
                    <strong>{zone.name}</strong>
                    <br />
                    Área personalizada · {money(zone.fee)}
                  </Tooltip>
                </Polygon>
              ) : (
                <Circle
                  key={zone.id}
                  center={zone.center}
                  radius={zone.radiusKm * 1000}
                  pathOptions={{
                    color: zone.color,
                    fillColor: zone.color,
                    fillOpacity: zone.active ? 0.16 : 0.04,
                    opacity: zone.active ? 0.9 : 0.35,
                    weight: selectedZoneId === zone.id ? 4 : 2
                  }}
                  eventHandlers={{ click: () => setSelectedZoneId(zone.id) }}
                >
                  <Tooltip sticky>
                    <strong>{zone.name}</strong>
                    <br />
                    Raio de {zone.radiusKm} km · {money(zone.fee)}
                  </Tooltip>
                </Circle>
              )
            )}
            {drawing && drawingPoints.length > 0 && (
              <Polyline
                positions={drawingCursor ? [...drawingPoints, drawingCursor] : drawingPoints}
                pathOptions={{ color: '#b80c00', dashArray: '7 7', weight: 3 }}
              />
            )}
            {drawing &&
              drawingPoints.map((point, index) => (
                <CircleMarker
                  key={`${point[0]}-${point[1]}-${index}`}
                  center={point}
                  radius={index === 0 ? (nearDrawingStart ? 10 : 7) : 4}
                  pathOptions={{
                    color: '#fff',
                    fillColor: index === 0 && nearDrawingStart ? '#20a77d' : '#b80c00',
                    fillOpacity: 1,
                    weight: index === 0 ? 3 : 2
                  }}
                >
                  {index === 0 && drawingPoints.length >= 3 ? (
                    <Tooltip direction="top" permanent={nearDrawingStart} offset={[0, -8]}>
                      {nearDrawingStart ? 'Clique para fechar' : 'Ponto inicial'}
                    </Tooltip>
                  ) : null}
                </CircleMarker>
              ))}
            {draftPolygon && (
              <Polygon
                positions={draftPolygon}
                pathOptions={{ color: '#b80c00', fillColor: '#b80c00', fillOpacity: 0.16, dashArray: '7 7', weight: 3 }}
              />
            )}
          </MapContainer>
        </div>

        <aside className="delivery-zones-card">
          <details
            id="endereco-da-loja"
            className="store-address-card"
            open={addressOpen}
            onToggle={(event) => setAddressOpen(event.currentTarget.open)}
          >
            <summary>
              <span>
                <strong>Endereço da loja</strong>
                <small>{storeAddress ? 'Origem cadastrada' : 'Defina o ponto de partida'}</small>
              </span>
              <i aria-hidden="true" />
            </summary>
            <div className="store-address-form">
              <label className="store-cep">
                <span>CEP</span>
                <span>
                  <input
                    inputMode="numeric"
                    value={cep}
                    onChange={(event) => setCep(event.target.value)}
                    placeholder="00000-000"
                  />
                  <button type="button" onClick={searchCep} disabled={addressLoading}>
                    {addressLoading ? 'Buscando...' : 'Buscar CEP'}
                  </button>
                </span>
              </label>
              <label>
                <span>Rua</span>
                <input
                  value={street}
                  onChange={(event) => setStreet(event.target.value)}
                  placeholder="Rua ou avenida"
                />
              </label>
              <div className="store-address-row">
                <label>
                  <span>Número</span>
                  <input value={number} onChange={(event) => setNumber(event.target.value)} placeholder="123" />
                </label>
                <label>
                  <span>Complemento</span>
                  <input
                    value={complement}
                    onChange={(event) => setComplement(event.target.value)}
                    placeholder="Sala, bloco..."
                  />
                </label>
              </div>
              <label>
                <span>Bairro</span>
                <input
                  value={neighborhood}
                  onChange={(event) => setNeighborhood(event.target.value)}
                  placeholder="Bairro"
                />
              </label>
              <div className="store-address-row city">
                <label>
                  <span>Cidade</span>
                  <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Cidade" />
                </label>
                <label>
                  <span>UF</span>
                  <input
                    maxLength={2}
                    value={state}
                    onChange={(event) => setState(event.target.value)}
                    placeholder="SP"
                  />
                </label>
              </div>
              <label className="store-map-link">
                <span>Ponto exato pelo Google Maps (opcional)</span>
                <span>
                  <input
                    value={mapLink}
                    onChange={(event) => setMapLink(event.target.value)}
                    placeholder="Cole o link ou as coordenadas"
                  />
                  <button type="button" onClick={() => void applyMapLink()} disabled={addressLoading}>
                    Usar este ponto
                  </button>
                </span>
                <small>
                  O pino ficou no lugar errado? No Google Maps, abra a loja, toque em Compartilhar e cole o link aqui.
                  Também dá para clicar no mapa, no ponto exato da loja.
                </small>
              </label>
              <p className="store-address-message" role="status">
                {addressMessage}
              </p>
              <button type="button" className="store-address-save" onClick={saveStoreAddress} disabled={addressLoading}>
                {addressLoading
                  ? 'Localizando...'
                  : storeAddress
                    ? 'Atualizar endereço da loja'
                    : 'Cadastrar endereço da loja'}
              </button>
            </div>
          </details>
          <div className="delivery-zone-form delivery-radius-card">
            <header>
              <strong>Raio geral da loja</strong>
              <span>
                Fora das regiões desenhadas, quem está até este raio da loja paga a taxa do raio. Use 0 para entregar só
                nas regiões.
              </span>
            </header>
            <div className="delivery-zone-fields">
              <label>
                <span>Raio (km)</span>
                <input
                  inputMode="decimal"
                  value={radiusDraft.km}
                  onChange={(event) => setRadiusDraft((atual) => ({ ...atual, km: event.target.value }))}
                />
              </label>
              <label>
                <span>Taxa no raio (R$)</span>
                <input
                  inputMode="decimal"
                  value={radiusDraft.fee}
                  onChange={(event) => setRadiusDraft((atual) => ({ ...atual, fee: event.target.value }))}
                />
              </label>
            </div>
            {radiusMessage && (
              <p className="delivery-zone-message" role="status">
                {radiusMessage}
              </p>
            )}
            <button type="button" className="button" onClick={() => void saveRadius()}>
              Salvar raio
            </button>
          </div>

          <div className="delivery-zone-form">
            <header>
              <strong>Nova área</strong>
              <span>Use o lápis para desenhar os limites da região.</span>
            </header>
            {draftPolygon ? (
              <>
                <label>
                  <span>Nome da área</span>
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Ex.: Centro"
                    autoFocus
                  />
                </label>
                <div className="delivery-zone-fields">
                  <label>
                    <span>Taxa de entrega</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={fee}
                      onChange={(event) => setFee(Number(event.target.value))}
                    />
                  </label>
                  <label>
                    <span>Pedido mínimo</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={minimumOrder}
                      onChange={(event) => setMinimumOrder(Number(event.target.value))}
                    />
                  </label>
                  <label>
                    <span>Prioridade</span>
                    <input
                      type="number"
                      min="0"
                      max="99"
                      step="1"
                      value={priority}
                      onChange={(event) => setPriority(Number(event.target.value))}
                    />
                  </label>
                </div>
                <small className="delivery-zone-hint">
                  Se esta região ficar dentro de outra, vale a de prioridade maior. No empate, vale a menor.
                </small>
              </>
            ) : (
              <div className="delivery-zone-awaiting">
                <strong>{drawing ? 'Desenhando área' : 'Nenhuma área desenhada'}</strong>
                <span>
                  {drawing
                    ? drawingPoints.length < 3
                      ? 'Marque pelo menos três pontos no mapa.'
                      : 'Clique no primeiro ponto para fechar a área.'
                    : 'Clique no lápis e marque os limites no mapa.'}
                </span>
              </div>
            )}
            <p className="delivery-zone-message" role="status">
              {message}
            </p>
            {draftPolygon && (
              <button type="button" className="button" onClick={addZone}>
                Salvar área
              </button>
            )}
          </div>

          <div className="delivery-zone-list">
            <header>
              <strong>Regiões configuradas</strong>
              <span>{zones.length}</span>
            </header>
            {zones.length === 0 ? (
              <p className="delivery-zone-empty ui-empty">Nenhuma área cadastrada.</p>
            ) : (
              zones.map((zone) => (
                <article
                  key={zone.id}
                  className={selectedZoneId === zone.id ? 'is-selected' : ''}
                  onClick={() => setSelectedZoneId(zone.id)}
                >
                  <i style={{ background: zone.color }} />
                  <div>
                    <strong>{zone.name}</strong>
                    <span>
                      {zone.points?.length ? 'Área personalizada' : `${zone.radiusKm} km`} · {money(zone.fee)} · mínimo{' '}
                      {money(zone.minimumOrder)}
                      {zone.priority ? ` · prioridade ${zone.priority}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="delivery-zone-edit"
                    aria-label={`Editar ${zone.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedZoneId(zone.id);
                      openZoneEdit(zone);
                    }}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className={zone.active ? 'is-active' : ''}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleZone(zone.id);
                    }}
                  >
                    {zone.active ? 'Ativa' : 'Pausada'}
                  </button>
                  <button
                    type="button"
                    className="delivery-zone-remove"
                    aria-label={`Excluir ${zone.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      removeZone(zone.id);
                    }}
                  >
                    ×
                  </button>
                  {zoneEdit?.id === zone.id && (
                    <div
                      className="delivery-zone-editor"
                      role="group"
                      aria-label={`Editar a região ${zone.name}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <label>
                        <span>Nome</span>
                        <input
                          value={zoneEdit.name}
                          onChange={(event) => setZoneEdit({ ...zoneEdit, name: event.target.value })}
                          autoFocus
                        />
                      </label>
                      <div className="delivery-zone-fields">
                        <label>
                          <span>Taxa (R$)</span>
                          <input
                            inputMode="decimal"
                            value={zoneEdit.fee}
                            onChange={(event) => setZoneEdit({ ...zoneEdit, fee: event.target.value })}
                          />
                        </label>
                        <label>
                          <span>Mínimo (R$)</span>
                          <input
                            inputMode="decimal"
                            value={zoneEdit.minimumOrder}
                            onChange={(event) => setZoneEdit({ ...zoneEdit, minimumOrder: event.target.value })}
                          />
                        </label>
                        <label>
                          <span>Prioridade</span>
                          <input
                            type="number"
                            min="0"
                            max="99"
                            value={zoneEdit.priority}
                            onChange={(event) => setZoneEdit({ ...zoneEdit, priority: event.target.value })}
                          />
                        </label>
                      </div>
                      <div className="delivery-zone-editor-acoes">
                        <button type="button" onClick={() => setZoneEdit(null)}>
                          Cancelar
                        </button>
                        <button type="button" className="button" onClick={saveZoneEdit}>
                          Salvar região
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
