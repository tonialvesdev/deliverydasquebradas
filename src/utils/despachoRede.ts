import { distanciaKm } from './coberturaEntrega';
import type { VeiculoRede } from './redeEntregadores';

/**
 * Distribuição das entregas da rede (fase 3): quem pode receber a oferta, em que ordem, quanto o entregador recebe e
 * quando o código de entrega é pedido. Funções puras: o servidor, o app e os testes usam as mesmas.
 */

export const OFERTA_SEGUNDOS = 20;
/** A posição do entregador vale por 2 minutos; depois disso ele não recebe oferta até mandar outra. */
export const POSICAO_VALIDA_MS = 2 * 60_000;
/** Distância máxima (em linha reta) do entregador até a loja para receber a oferta. */
export const MAX_KM_ATE_LOJA = 5;
/** Linha reta × fator = estimativa do caminho pelas ruas (até entrar a rota real). */
export const FATOR_TRANSITO = 1.3;
/** Até onde cada veículo leva (km do caminho estimado da loja ao cliente). */
export const LIMITE_KM_VEICULO: Record<VeiculoRede, number> = { pe: 2, bike: 4, moto: 15, carro: 20 };
const VELOCIDADE_KMH: Record<VeiculoRede, number> = { pe: 5, bike: 14, moto: 25, carro: 22 };

/** Repasse provisório (até a fase 4 trazer a configuração por cidade): base até 2 km + por km acima, de 50 em 50 centavos. */
export const REPASSE_BASE_CENTAVOS = 600;
export const REPASSE_KM_INCLUIDO = 2;
export const REPASSE_POR_KM_CENTAVOS = 150;

export type Ponto = { latitude: number; longitude: number };

export type PresencaRede = {
  /** id do entregador */
  id: string;
  online: boolean;
  latitude?: number;
  longitude?: number;
  precisao?: number;
  em?: string;
};

export type CandidatoRede = { id: string; situacao: string; veiculo?: VeiculoRede };

export type Elegivel = { id: string; kmAteLoja: number; minutosAteLoja: number };

/** Caminho estimado entre dois pontos (km, com o fator de trânsito). */
export const kmPelasRuas = (a: Ponto, b: Ponto) =>
  distanciaKm([a.latitude, a.longitude], [b.latitude, b.longitude]) * FATOR_TRANSITO;

/**
 * Quem pode receber a oferta agora, do mais rápido até a loja para o mais lento. Elegível: aprovado, online, sem
 * entrega em andamento, com posição recente, perto da loja e com veículo que alcança o cliente.
 */
export function elegiveis(
  entregadores: CandidatoRede[],
  presencas: PresencaRede[],
  ocupados: Set<string>,
  loja: Ponto,
  kmDaEntrega: number,
  agora: number,
  jaTentados: Set<string> = new Set()
): Elegivel[] {
  const porId = new Map(presencas.map((presenca) => [presenca.id, presenca]));
  const lista: Elegivel[] = [];
  for (const entregador of entregadores) {
    if (entregador.situacao !== 'aprovado' || !entregador.veiculo) continue;
    if (ocupados.has(entregador.id) || jaTentados.has(entregador.id)) continue;
    const presenca = porId.get(entregador.id);
    if (!presenca?.online || presenca.latitude === undefined || presenca.longitude === undefined || !presenca.em)
      continue;
    if (agora - Date.parse(presenca.em) > POSICAO_VALIDA_MS) continue;
    if (kmDaEntrega > LIMITE_KM_VEICULO[entregador.veiculo]) continue;
    const ate = distanciaKm([presenca.latitude, presenca.longitude], [loja.latitude, loja.longitude]);
    if (ate > MAX_KM_ATE_LOJA) continue;
    const minutos = ((ate * FATOR_TRANSITO) / VELOCIDADE_KMH[entregador.veiculo]) * 60;
    lista.push({
      id: entregador.id,
      kmAteLoja: Math.round(ate * 10) / 10,
      minutosAteLoja: Math.max(1, Math.round(minutos))
    });
  }
  return lista.sort(
    (a, b) => a.minutosAteLoja - b.minutosAteLoja || a.kmAteLoja - b.kmAteLoja || a.id.localeCompare(b.id)
  );
}

/** Repasse ao entregador em centavos, pelo caminho estimado da loja ao cliente. */
export function repasseCentavos(kmDaEntrega: number) {
  const acima = Math.max(0, kmDaEntrega - REPASSE_KM_INCLUIDO);
  const bruto = REPASSE_BASE_CENTAVOS + acima * REPASSE_POR_KM_CENTAVOS;
  return Math.ceil(bruto / 50) * 50;
}

/** Pedido a partir deste valor (R$) sempre pede o código na porta: é a prova contra o "não recebi". */
export const CODIGO_A_PARTIR_DE_REAIS = 100;

/**
 * Código de 4 dígitos que o cliente diz ao entregador: obrigatório quando o pedido já foi pago pelo app (Pix ou
 * cartão online), porque é a prova de que chegou, e em todo pedido de R$ 100 ou mais. Fora isso, pago na entrega, o
 * próprio pagamento é a prova.
 */
export const exigeCodigo = (pedido: { pixOnline?: boolean; onlinePayment?: unknown; total?: number }) =>
  Boolean(pedido.pixOnline || pedido.onlinePayment || (pedido.total ?? 0) >= CODIGO_A_PARTIR_DE_REAIS);

export const gerarCodigo = (aleatorio: () => number = Math.random) =>
  String(Math.floor(aleatorio() * 10_000)).padStart(4, '0');

/** Cliente não atende: o entregador espera este tempo no endereço antes de poder tirar a foto e encerrar. */
export const ESPERA_CLIENTE_AUSENTE_MS = 10 * 60_000;
/** A foto do cliente ausente só vale perto do endereço (o GPS do celular erra algumas dezenas de metros). */
export const DISTANCIA_MAXIMA_AUSENTE_M = 300;

/** Etapas da entrega, na ordem em que o entregador avança. */
export type EtapaEntrega = 'indo_loja' | 'na_loja' | 'retirado' | 'no_cliente' | 'entregue';
export const PROXIMA_ETAPA: Record<Exclude<EtapaEntrega, 'entregue'>, EtapaEntrega> = {
  indo_loja: 'na_loja',
  na_loja: 'retirado',
  retirado: 'no_cliente',
  no_cliente: 'entregue'
};
export const BOTAO_DA_ETAPA: Record<Exclude<EtapaEntrega, 'entregue'>, string> = {
  indo_loja: 'Cheguei na loja',
  na_loja: 'Peguei o pedido',
  retirado: 'Cheguei no cliente',
  no_cliente: 'Entreguei'
};
export const NOME_ETAPA: Record<EtapaEntrega, string> = {
  indo_loja: 'Indo até a loja',
  na_loja: 'Na loja',
  retirado: 'Levando ao cliente',
  no_cliente: 'No endereço do cliente',
  entregue: 'Entregue'
};

/** Dia (AAAA-MM-DD) no horário de Brasília. */
export const diaEmSaoPaulo = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);

/** Ganhos de hoje e dos últimos 7 dias (incluindo hoje), em centavos. */
export function resumoDeGanhos(entregas: { entregueEm?: string; repasseCentavos: number }[], agora: Date) {
  const hoje = diaEmSaoPaulo(agora.toISOString());
  const seteDias = diaEmSaoPaulo(new Date(agora.getTime() - 6 * 86_400_000).toISOString());
  const resumo = { hoje: { entregas: 0, centavos: 0 }, semana: { entregas: 0, centavos: 0 } };
  for (const entrega of entregas) {
    if (!entrega.entregueEm) continue;
    const dia = diaEmSaoPaulo(entrega.entregueEm);
    if (dia >= seteDias && dia <= hoje) {
      resumo.semana.entregas += 1;
      resumo.semana.centavos += entrega.repasseCentavos;
    }
    if (dia === hoje) {
      resumo.hoje.entregas += 1;
      resumo.hoje.centavos += entrega.repasseCentavos;
    }
  }
  return resumo;
}

export const emReais = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
