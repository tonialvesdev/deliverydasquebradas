import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';

type NominatimResult = {
  lat: string;
  lon: string;
  display_name: string;
  addresstype?: string;
  address?: { house_number?: string; road?: string; postcode?: string; country_code?: string };
};

const router = Router();
const text = (value: unknown, max = 140) => typeof value === 'string' ? value.trim().slice(0, max) : '';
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

router.post(
  '/address',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const street = text(req.body?.street);
    const number = text(req.body?.number, 20);
    const neighborhood = text(req.body?.neighborhood);
    const city = text(req.body?.city);
    const state = text(req.body?.state, 2).toUpperCase();
    const postalcode = text(req.body?.cep, 9).replace(/\D/g, '');
    if (!street || !number || !city || !state) return res.status(400).json({ message: 'Informe rua, número, cidade e estado.' });

    const common = { format: 'jsonv2', addressdetails: '1', limit: '5', countrycodes: 'br' };
    let results = await searchNominatim(new URLSearchParams({
      ...common, street: `${number} ${street}`, city, state, country: 'Brasil', ...(postalcode ? { postalcode } : {})
    }));

    // Alguns endereços brasileiros não respondem à busca estruturada, mas são
    // encontrados corretamente quando bairro e CEP participam da consulta livre.
    if (!results.length) {
      results = await searchNominatim(new URLSearchParams({
        ...common, q: [street, number, neighborhood, city, state, postalcode, 'Brasil'].filter(Boolean).join(', ')
      }));
    }
    if (!results.length) return res.status(404).json({ message: 'Endereço não localizado. Ajuste o ponto manualmente no mapa.' });

    const expectedNumber = normalizeNumber(number);
    const exact = results.find((item) => normalizeNumber(item.address?.house_number || '') === expectedNumber);
    const selected = exact || results[0];
    const latitude = Number(selected.lat);
    const longitude = Number(selected.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return res.status(502).json({ message: 'O serviço de mapas retornou coordenadas inválidas.' });

    res.json({
      latitude,
      longitude,
      precision: exact ? 'house' : 'street',
      displayName: selected.display_name
    });
  })
);

export default router;
