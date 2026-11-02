import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearGeocodingCache, geocodeAddress } from './geocoding';

const endereco = {
  cep: '22790-000',
  street: 'Rua São Jorge',
  number: '400',
  neighborhood: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ'
};
const resposta = [
  { lat: '-22.95', lon: '-43.38', display_name: 'Rua São Jorge, 400', address: { house_number: '400' } }
];

afterEach(() => {
  vi.unstubAllGlobals();
  clearGeocodingCache();
});

describe('localização do endereço', () => {
  it('consulta o mapa uma vez por endereço, mesmo com pedidos simultâneos ou escrita diferente', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(resposta)));
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([geocodeAddress(endereco), geocodeAddress(endereco)]);
    const c = await geocodeAddress({ ...endereco, street: '  rua sao jorge ', cep: '22790000' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toMatchObject({ latitude: -22.95, precision: 'house' });
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('não guarda falha do serviço: tenta de novo na próxima vez', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('limite', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(resposta)));
    vi.stubGlobal('fetch', fetchMock);
    await expect(geocodeAddress(endereco)).rejects.toThrow(/429/);
    await expect(geocodeAddress(endereco)).resolves.toMatchObject({ latitude: -22.95 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
