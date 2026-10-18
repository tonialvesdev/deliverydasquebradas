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

async function searchNominatim(parameters: URLSearchParams) {
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${parameters}`, {
    headers: {
      'User-Agent': 'MaisPedidoAI/0.1 (delivery-address-geocoding)',
      'Accept-Language': 'pt-BR,pt;q=0.9'
    },
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) throw new Error(`Nominatim respondeu ${response.status}`);
  return await response.json() as NominatimResult[];
}

export async function geocodeAddress(address: GeocodingAddress): Promise<GeocodingResult | null> {
  const postalcode = address.cep.replace(/\D/g, '');
  const common = { format: 'jsonv2', addressdetails: '1', limit: '5', countrycodes: 'br' };
  let results = await searchNominatim(new URLSearchParams({
    ...common,
    street: `${address.number} ${address.street}`,
    city: address.city,
    state: address.state,
    country: 'Brasil',
    ...(postalcode ? { postalcode } : {})
  }));

  if (!results.length) {
    results = await searchNominatim(new URLSearchParams({
      ...common,
      q: [address.street, address.number, address.neighborhood, address.city, address.state, postalcode, 'Brasil'].filter(Boolean).join(', ')
    }));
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
