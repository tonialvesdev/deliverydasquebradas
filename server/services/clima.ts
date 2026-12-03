import { tipoDoCodigo, type Clima } from '../../src/utils/climaDoEntregador';

/**
 * Tempo atual para o app do entregador (Open-Meteo: grátis e sem chave). Guardado por 15 minutos por região
 * (~1 km), para não consultar a cada entregador. Falhou: o app segue sem o tempo (dia e noite pelo relógio).
 */

const VALIDADE_MS = 15 * 60_000;
const cache = new Map<string, { clima: Clima; em: number }>();

export async function climaAgora(latitude: number, longitude: number): Promise<Clima | null> {
  const chave = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  const guardado = cache.get(chave);
  if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.clima;
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(3)}&longitude=${longitude.toFixed(3)}` +
      '&current=temperature_2m,weather_code,is_day&timezone=America%2FSao_Paulo';
    const resposta = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!resposta.ok) return guardado?.clima ?? null;
    const dados = (await resposta.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    };
    if (typeof dados.current?.weather_code !== 'number') return guardado?.clima ?? null;
    const clima: Clima = {
      tipo: tipoDoCodigo(dados.current.weather_code),
      temperatura: dados.current.temperature_2m,
      eDia: dados.current.is_day === 1
    };
    if (cache.size > 5000) cache.clear();
    cache.set(chave, { clima, em: Date.now() });
    return clima;
  } catch {
    return guardado?.clima ?? null;
  }
}
