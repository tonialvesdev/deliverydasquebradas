import type { DeliveryZone } from '../types';

/**
 * Cobertura da loja: onde ela aceita entregar e por quanto. A mesma regra vale no servidor (cotação e pedido), na
 * vitrine e no app (lojas que entregam no endereço do cliente).
 *
 * - Regiões ativas: o endereço dentro de uma região paga a taxa dela. Quando cai em mais de uma (uma dentro da
 *   outra), vale a de maior prioridade; no empate, a menor (a mais específica).
 * - Raio geral da loja: fora de qualquer região, o endereço até esse raio (em km, a partir da loja) paga a taxa
 *   padrão. Sem raio (0), só as regiões contam.
 * - Fora das regiões e do raio: a loja não entrega.
 *
 * Cobertura não é disponibilidade de entregador: aqui só se responde "a loja atende este endereço?".
 */

export type Ponto = [number, number];

export const SEM_COBERTURA = 'Sinto muito, não entregamos na sua região';

/** Distância em linha reta (km), pela fórmula de haversine. */
export function distanciaKm(a: Ponto, b: Ponto) {
  const rad = (valor: number) => (valor * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** O ponto está dentro do polígono (lista de [lat, lng])? Lado de fora inclui a borda exata em alguns casos. */
export function pontoNoPoligono(ponto: Ponto, poligono: Ponto[]) {
  const [lat, lng] = ponto;
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const [yi, xi] = poligono[i];
    const [yj, xj] = poligono[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi) dentro = !dentro;
  }
  return dentro;
}

const desenhada = (zona: DeliveryZone) => Boolean(zona.points && zona.points.length >= 3);

/** Área aproximada da região em km² (só para desempatar: a menor é a mais específica). */
export function areaKm2(zona: DeliveryZone) {
  if (!desenhada(zona)) return Math.PI * Math.max(0, zona.radiusKm) ** 2;
  const pontos = zona.points!;
  const latMedia = (pontos.reduce((soma, [lat]) => soma + lat, 0) / pontos.length) * (Math.PI / 180);
  const kmLat = 111.32;
  const kmLng = 111.32 * Math.cos(latMedia);
  let dobro = 0;
  for (let i = 0, j = pontos.length - 1; i < pontos.length; j = i++)
    dobro += pontos[j][1] * kmLng * (pontos[i][0] * kmLat) - pontos[i][1] * kmLng * (pontos[j][0] * kmLat);
  return Math.abs(dobro) / 2;
}

const contem = (zona: DeliveryZone, ponto: Ponto) =>
  desenhada(zona)
    ? pontoNoPoligono(ponto, zona.points!)
    : zona.radiusKm > 0 && distanciaKm(ponto, zona.center) <= zona.radiusKm;

/** Região ativa que vale para o ponto: maior prioridade e, no empate, a menor área. */
export function regiaoDoPonto(zonas: DeliveryZone[], ponto?: Ponto) {
  if (!ponto) return undefined;
  return zonas
    .filter((zona) => zona.active && contem(zona, ponto))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || areaKm2(a) - areaKm2(b))[0];
}

export type ConfigCobertura = {
  zonas: DeliveryZone[];
  /** Onde fica a loja (centro do raio geral). */
  loja?: Ponto;
  /** Raio geral em km; 0 ou vazio = só as regiões. */
  raioKm?: number;
  /** Taxa para quem está no raio geral, fora das regiões. */
  taxaPadrao: number;
  /** Pedido mínimo geral da loja. */
  minimoLoja: number;
};

export type Cobertura =
  | {
      atende: true;
      taxa: number;
      minimo: number;
      /** Região usada; sem região, o endereço entrou pelo raio geral. */
      zona?: DeliveryZone;
      distanciaKm?: number;
    }
  | { atende: false; motivo: string; distanciaKm?: number };

/** A loja tem alguma forma de entregar (região ativa ou raio geral)? */
export const temCobertura = (config: Pick<ConfigCobertura, 'zonas' | 'loja' | 'raioKm'>) =>
  config.zonas.some((zona) => zona.active) || Boolean(config.loja && (config.raioKm ?? 0) > 0);

const km = (valor: number) => `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;

/** A loja atende este endereço? Com qual taxa e pedido mínimo? */
export function coberturaDoPonto(config: ConfigCobertura, ponto?: Ponto): Cobertura {
  if (!ponto || !temCobertura(config)) return { atende: false, motivo: SEM_COBERTURA };
  const distancia = config.loja ? Math.round(distanciaKm(config.loja, ponto) * 10) / 10 : undefined;
  const zona = regiaoDoPonto(config.zonas, ponto);
  if (zona)
    return {
      atende: true,
      taxa: zona.fee,
      minimo: Math.max(config.minimoLoja, zona.minimumOrder ?? 0),
      zona,
      distanciaKm: distancia
    };
  const raio = config.raioKm ?? 0;
  if (raio > 0 && distancia !== undefined && distancia <= raio)
    return { atende: true, taxa: config.taxaPadrao, minimo: config.minimoLoja, distanciaKm: distancia };
  return {
    atende: false,
    motivo:
      raio > 0 && distancia !== undefined
        ? `Este endereço fica a ${km(distancia)} da loja, e ela entrega até ${km(raio)}.`
        : SEM_COBERTURA,
    distanciaKm: distancia
  };
}

const reais = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Mensagem do pedido mínimo, dizendo quanto falta; vazio quando o pedido já alcança o mínimo. */
export function faltaParaMinimo(subtotal: number, minimo: number) {
  const falta = Math.round((minimo - subtotal) * 100) / 100;
  if (minimo <= 0 || falta <= 0) return '';
  return `Faltam ${reais(falta)} para o pedido mínimo de ${reais(minimo)} neste endereço.`;
}
