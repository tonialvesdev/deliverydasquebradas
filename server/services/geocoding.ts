export type GeocodingAddress = {
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
};

export type GeocodingResult = {
  latitude: number;
  longitude: number;
  precision: 'house' | 'street';
  displayName: string;
};

type NominatimResult = {
  lat: string;
  lon: string;
  display_name: string;
  address?: { house_number?: string };
};

const normalizeNumber = (value: string) => value.toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]/g, '');

/**
 * O Nominatim aceita 1 consulta por segundo por servidor e bloqueia quem passa disso: aí o
 * cálculo de entrega para em todas as lojas. As consultas saem em fila, uma por vez e
 * espaçadas, mesmo que muitos endereços novos cheguem juntos.
 */
const NOMINATIM_INTERVAL_MS = process.env.VITEST ? 0 : 1_100;
let nominatimQueue: Promise<unknown> = Promise.resolve();

function searchNominatim(parameters: URLSearchParams) {
  const turn = nominatimQueue.then(() => requestNominatim(parameters));
  nominatimQueue = turn
    .catch(() => undefined)
    .then(() => new Promise((done) => setTimeout(done, NOMINATIM_INTERVAL_MS)));
  return turn;
}

async function requestNominatim(parameters: URLSearchParams) {
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${parameters}`, {
    headers: {
      'User-Agent': 'MaisPedidos/0.1 (delivery-address-geocoding)',
      'Accept-Language': 'pt-BR,pt;q=0.9'
    },
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) throw new Error(`Nominatim respondeu ${response.status}`);
  return (await response.json()) as NominatimResult[];
}

/**
 * A taxa de entrega é recalculada sozinha enquanto o cliente monta o pedido (mudou a
 * quantidade, mudou o mínimo). O mesmo endereço não precisa ir ao mapa de novo: o
 * resultado fica guardado por um dia, e consultas iguais ao mesmo tempo viram uma só.
 * Isso também respeita o limite de uso do Nominatim (1 consulta por segundo).
 */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 1000;
const cache = new Map<string, { expiresAt: number; result: Promise<GeocodingResult | null> }>();

const cacheKey = (address: GeocodingAddress) =>
  [address.cep.replace(/\D/g, ''), address.street, address.number, address.city, address.state]
    .map((part) => part.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim())
    .join('|');

/** O endereço já foi consultado (ou está sendo): não vai ao mapa de novo. */
export function isGeocodeCached(address: GeocodingAddress) {
  const saved = cache.get(cacheKey(address));
  return Boolean(saved && saved.expiresAt > Date.now());
}

export function geocodeAddress(address: GeocodingAddress): Promise<GeocodingResult | null> {
  const key = cacheKey(address);
  const now = Date.now();
  const saved = cache.get(key);
  if (saved && saved.expiresAt > now) return saved.result;
  const result = lookupAddress(address);
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, result });
  // Falha do serviço (fora do ar, limite) não fica guardada: a próxima tentativa consulta de novo.
  result.catch(() => {
    if (cache.get(key)?.result === result) cache.delete(key);
  });
  if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return result;
}

/** Só para testes. */
export const clearGeocodingCache = () => cache.clear();

async function lookupAddress(address: GeocodingAddress): Promise<GeocodingResult | null> {
  const postalcode = address.cep.replace(/\D/g, '');
  const common = { format: 'jsonv2', addressdetails: '1', limit: '5', countrycodes: 'br' };
  let results = await searchNominatim(
    new URLSearchParams({
      ...common,
      street: `${address.number} ${address.street}`,
      city: address.city,
      state: address.state,
      country: 'Brasil',
      ...(postalcode ? { postalcode } : {})
    })
  );

  if (!results.length) {
    results = await searchNominatim(
      new URLSearchParams({
        ...common,
        q: [address.street, address.number, address.neighborhood, address.city, address.state, postalcode, 'Brasil']
          .filter(Boolean)
          .join(', ')
      })
    );
  }
  if (!results.length) return null;

  const expectedNumber = normalizeNumber(address.number);
  const exact = results.find((item) => normalizeNumber(item.address?.house_number || '') === expectedNumber);
  const selected = exact || results[0];
  const latitude = Number(selected.lat);
  const longitude = Number(selected.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  return {
    latitude,
    longitude,
    precision: exact ? 'house' : 'street',
    displayName: selected.display_name
  };
}

/**
 * Ponto no mapa de um CEP (robô do WhatsApp: "meu CEP é 89010-000"). Vem da BrasilAPI, que já traz as
 * coordenadas da maioria dos CEPs; sem elas, procura a rua do CEP no mapa. Devolve null quando o CEP não existe
 * ou não foi achado. Só o CEP sai do servidor (nenhum dado do cliente). Guardado por um dia.
 */
const cepCache = new Map<string, { expiresAt: number; result: Promise<[number, number] | null> }>();

export function pointFromCep(cep: string): Promise<[number, number] | null> {
  const digits = cep.replace(/\D/g, '');
  if (digits.length !== 8) return Promise.resolve(null);
  const now = Date.now();
  const saved = cepCache.get(digits);
  if (saved && saved.expiresAt > now) return saved.result;
  const result = lookupCep(digits);
  cepCache.set(digits, { expiresAt: now + CACHE_TTL_MS, result });
  result.catch(() => {
    if (cepCache.get(digits)?.result === result) cepCache.delete(digits);
  });
  if (cepCache.size > CACHE_MAX_ENTRIES) cepCache.delete(cepCache.keys().next().value!);
  return result;
}

/** Só para testes. */
export const clearCepCache = () => cepCache.clear();

type BrasilApiCep = {
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  location?: { coordinates?: { latitude?: string | number; longitude?: string | number } };
};

async function lookupCep(cep: string): Promise<[number, number] | null> {
  const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${cep}`, { signal: AbortSignal.timeout(8_000) });
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok) throw new Error(`BrasilAPI respondeu ${response.status}`);
  const data = (await response.json()) as BrasilApiCep;
  const latitude = Number(data.location?.coordinates?.latitude);
  const longitude = Number(data.location?.coordinates?.longitude);
  if (Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0))
    return [latitude, longitude];
  if (!data.city || !data.state) return null;
  // Sem coordenadas: a rua (ou o bairro) do CEP no mapa.
  const found = await geocodeAddress({
    cep,
    street: data.street || data.neighborhood || '',
    number: '',
    neighborhood: data.neighborhood || '',
    city: data.city,
    state: data.state
  });
  return found ? [found.latitude, found.longitude] : null;
}
