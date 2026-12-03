/**
 * Tempo e período do dia para o app do entregador: o mapa e o app mudam de dia para noite, e o mapa mostra chuva,
 * nuvens ou sol. O tempo vem do Open-Meteo (grátis, sem chave), pelo servidor.
 */

export type TipoDeTempo = 'sol' | 'nublado' | 'neblina' | 'chuva' | 'tempestade';
export type Clima = { tipo: TipoDeTempo; temperatura?: number; eDia: boolean };
export type PreferenciaDeTema = 'auto' | 'dia' | 'noite';

/** Códigos do tempo (WMO, os mesmos do Open-Meteo) em poucos tipos que mudam o mapa. */
export function tipoDoCodigo(codigo: number): TipoDeTempo {
  if (codigo <= 1) return 'sol';
  if (codigo <= 3) return 'nublado';
  if (codigo === 45 || codigo === 48) return 'neblina';
  if (codigo >= 95) return 'tempestade';
  if ((codigo >= 51 && codigo <= 67) || (codigo >= 80 && codigo <= 82)) return 'chuva';
  // Neve e granizo não acontecem por aqui; se vierem, tratamos como chuva.
  return codigo >= 71 ? 'chuva' : 'nublado';
}

const ROTULO: Record<TipoDeTempo, { icone: string; texto: string }> = {
  sol: { icone: '☀️', texto: 'Sol' },
  nublado: { icone: '☁️', texto: 'Nublado' },
  neblina: { icone: '🌫️', texto: 'Neblina: vá devagar' },
  chuva: { icone: '🌧️', texto: 'Chuva agora: vá com cuidado' },
  tempestade: { icone: '⛈️', texto: 'Temporal: se puder, espere passar' }
};

/** O que aparece no selo do mapa (à noite, o sol vira lua). */
export function rotuloDoClima(clima: Clima) {
  const base = ROTULO[clima.tipo];
  const icone = !clima.eDia && clima.tipo === 'sol' ? '🌙' : base.icone;
  const texto = !clima.eDia && clima.tipo === 'sol' ? 'Céu limpo' : base.texto;
  const graus = clima.temperatura === undefined ? '' : ` · ${Math.round(clima.temperatura)}°`;
  return `${icone} ${texto}${graus}`;
}

/** Sem o tempo (sem internet ou localização): noite das 18h às 6h no horário de Brasília. */
export function noitePeloRelogio(agora: Date) {
  const hora = Number(
    new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(agora)
  );
  return hora < 6 || hora >= 18;
}

/** Tema do app: a escolha do entregador, ou automático pelo sol (Open-Meteo) e, sem ele, pelo relógio. */
export function eNoite(preferencia: PreferenciaDeTema, clima: Clima | null, agora: Date) {
  if (preferencia !== 'auto') return preferencia === 'noite';
  return clima ? !clima.eDia : noitePeloRelogio(agora);
}
