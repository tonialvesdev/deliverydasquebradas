import { kmPelasRuas, type Ponto } from '../../src/utils/despachoRede';

/**
 * Rota pelas ruas (openrouteservice). Só funciona com ORS_API_KEY no .env do servidor; sem a chave, ou se o serviço
 * demorar ou falhar, volta para a estimativa em linha reta × fator de trânsito. Nunca trava a distribuição.
 */

// O endereço antigo (api.openrouteservice.org) foi desligado pela HeiGIT em 2026-04-28.
const BASE = 'https://api.heigit.org/openrouteservice/v2';
const ESPERA_MS = 4000;
const VALIDADE_MS = 24 * 3_600_000;
const cache = new Map<string, { km: number; em: number }>();

const chave = () => process.env.ORS_API_KEY?.trim() || '';
export const rotasLigadas = () => Boolean(chave());
const arredondar = (ponto: Ponto) => `${ponto.latitude.toFixed(4)},${ponto.longitude.toFixed(4)}`;
const lngLat = (ponto: Ponto) => [ponto.longitude, ponto.latitude];

async function chamarOrs<T>(caminho: string, corpo: unknown): Promise<T | null> {
  try {
    const resposta = await fetch(`${BASE}${caminho}`, {
      method: 'POST',
      headers: { Authorization: chave(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(ESPERA_MS)
    });
    if (!resposta.ok) return null;
    return (await resposta.json()) as T;
  } catch {
    return null;
  }
}

/** Km do caminho de carro/moto entre dois pontos (1 casa decimal). */
export async function kmDaRota(de: Ponto, para: Ponto): Promise<number> {
  const estimado = Math.round(kmPelasRuas(de, para) * 10) / 10;
  if (!rotasLigadas()) return estimado;
  const id = `${arredondar(de)}>${arredondar(para)}`;
  const guardado = cache.get(id);
  if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.km;
  const dados = await chamarOrs<{ routes?: { summary?: { distance?: number } }[] }>('/directions/driving-car', {
    coordinates: [lngLat(de), lngLat(para)]
  });
  const metros = dados?.routes?.[0]?.summary?.distance;
  if (typeof metros !== 'number' || !Number.isFinite(metros)) return estimado;
  const km = Math.round((metros / 1000) * 10) / 10;
  if (cache.size > 2000) cache.clear();
  cache.set(id, { km, em: Date.now() });
  return km;
}

/**
 * Minutos de carro/moto de cada origem até a loja, numa única consulta. `null` quando a rota real não está
 * disponível (quem chama fica com a estimativa).
 */
export async function minutosAteLoja(origens: Ponto[], loja: Ponto): Promise<(number | null)[] | null> {
  if (!rotasLigadas() || !origens.length) return null;
  const dados = await chamarOrs<{ durations?: (number | null)[][] }>('/matrix/driving-car', {
    locations: [...origens.map(lngLat), lngLat(loja)],
    sources: origens.map((_, indice) => indice),
    destinations: [origens.length],
    metrics: ['duration']
  });
  if (!dados?.durations) return null;
  return dados.durations.map((linha) =>
    typeof linha?.[0] === 'number' ? Math.max(1, Math.round(linha[0] / 60)) : null
  );
}
