/**
 * Repasse dos entregadores da rede (decisões do dono, 2026-12-04): semanal, pago toda quarta-feira por Pix na chave
 * do CPF do entregador. Cada quarta paga as entregas da semana anterior (de quarta a terça, horário de Brasília).
 * Débitos (pedido extraviado, erro do entregador) são abatidos em até 30% de cada repasse; débito em aberto acima de
 * R$ 150 pausa a conta até falar com o suporte; semana abaixo de R$ 10 passa para a quarta seguinte.
 */

const FUSO_MS = 3 * 3_600_000;
const DIA_MS = 86_400_000;
export const ABATIMENTO_MAXIMO = 0.3;
export const PAUSA_ACIMA_DE_CENTAVOS = 15_000;
export const MINIMO_DO_REPASSE_CENTAVOS = 1_000;

const diaSP = (ms: number) => new Date(ms - FUSO_MS).toISOString().slice(0, 10);
const meiaNoiteSP = (dia: string) => Date.parse(`${dia}T00:00:00Z`) + FUSO_MS;

/** A quarta-feira (AAAA-MM-DD) em que a entrega feita em `ms` é paga: a primeira quarta depois do dia dela. */
export function quartaDoPagamento(ms: number) {
  const dia = diaSP(ms);
  const semana = new Date(`${dia}T12:00:00Z`).getUTCDay(); // 0 = domingo … 3 = quarta
  const faltam = ((3 - semana + 7) % 7) || 7;
  return diaSP(meiaNoiteSP(dia) + faltam * DIA_MS + 12 * 3_600_000);
}

/** Semana paga numa quarta: da quarta anterior (00:00) até a terça (23:59), em ms UTC. */
export function semanaDaQuarta(quarta: string) {
  const fim = meiaNoiteSP(quarta);
  return { de: fim - 7 * DIA_MS, ate: fim };
}

export type CalculoDoRepasse = {
  brutoCentavos: number;
  /** Trazido da semana anterior por ter ficado abaixo do mínimo. */
  acumuladoCentavos: number;
  abatidoCentavos: number;
  liquidoCentavos: number;
  /** Abaixo do mínimo: não paga agora, soma na próxima quarta. */
  acumula: boolean;
};

export function calcularRepasse(brutoCentavos: number, debitoAbertoCentavos: number, acumuladoCentavos = 0): CalculoDoRepasse {
  const base = brutoCentavos + acumuladoCentavos;
  const abatidoCentavos = Math.min(debitoAbertoCentavos, Math.floor(base * ABATIMENTO_MAXIMO));
  const liquidoCentavos = base - abatidoCentavos;
  return {
    brutoCentavos,
    acumuladoCentavos,
    abatidoCentavos,
    liquidoCentavos,
    acumula: liquidoCentavos > 0 && liquidoCentavos < MINIMO_DO_REPASSE_CENTAVOS
  };
}

/** Débito em aberto acima de R$ 150: o entregador não recebe ofertas até falar com o suporte. */
export const pausadoPorDebito = (debitoAbertoCentavos: number) => debitoAbertoCentavos > PAUSA_ACIMA_DE_CENTAVOS;
