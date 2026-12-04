import type { StorefrontOrder } from '../types';
import { preparationTook } from './linhaDoTempo';

/**
 * Início do dia do gestor: hoje comparado com o mesmo dia da semana passada até a mesma hora, o mês até agora
 * comparado com o mesmo período do mês anterior e os pedidos dos últimos 7 dias. Dia no horário de Brasília (UTC-3,
 * sem horário de verão). Pedidos cancelados ficam fora de vendas e contagens.
 */

const FUSO_MS = 3 * 3_600_000;
const DIA_MS = 86_400_000;

/** Meia-noite (horário de Brasília) do dia de `ms`, em milissegundos UTC. */
export const meiaNoiteSP = (ms: number) => Math.floor((ms - FUSO_MS) / DIA_MS) * DIA_MS + FUSO_MS;

export type Periodo = { vendas: number; pedidos: number; preparoMedio: number | null };
export type ResumoDoInicio = {
  hoje: Periodo;
  semanaPassada: Periodo;
  mes: Periodo;
  mesAnterior: Periodo;
  /** Últimos 7 dias (o último é hoje): dia (AAAA-MM-DD) e vendas. */
  dias: { dia: string; vendas: number; pedidos: number }[];
};

const valido = (pedido: StorefrontOrder) => pedido.status !== 'cancelled';

function periodo(pedidos: StorefrontOrder[], de: number, ate: number): Periodo {
  let vendas = 0;
  let total = 0;
  const preparos: number[] = [];
  for (const pedido of pedidos) {
    const quando = Date.parse(pedido.createdAt);
    if (!valido(pedido) || quando < de || quando >= ate) continue;
    vendas += pedido.total ?? 0;
    total += 1;
    const levou = preparationTook(pedido);
    if (levou !== null && levou <= 180) preparos.push(levou);
  }
  return {
    vendas: Math.round(vendas * 100) / 100,
    pedidos: total,
    preparoMedio: preparos.length ? Math.round(preparos.reduce((soma, valor) => soma + valor, 0) / preparos.length) : null
  };
}

/** Dia 1 do mês (horário de Brasília) de `ms`, deslocado `meses` (negativo = antes). */
function inicioDoMes(ms: number, meses = 0) {
  const local = new Date(ms - FUSO_MS);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + meses, 1) + FUSO_MS;
}

export function resumoDoInicio(pedidos: StorefrontOrder[], agora = Date.now()): ResumoDoInicio {
  const hoje = meiaNoiteSP(agora);
  const decorrido = agora - hoje;
  const mes = inicioDoMes(agora);
  const mesAnterior = inicioDoMes(agora, -1);
  // Mesmo período no mês anterior: até o mesmo dia e hora (sem passar do fim daquele mês).
  const fimMesAnterior = Math.min(mesAnterior + (agora - mes), mes);
  const dias = Array.from({ length: 7 }, (_, indice) => {
    const inicio = hoje - (6 - indice) * DIA_MS;
    const resumo = periodo(pedidos, inicio, inicio + DIA_MS);
    return {
      dia: new Date(inicio - FUSO_MS).toISOString().slice(0, 10),
      vendas: resumo.vendas,
      pedidos: resumo.pedidos
    };
  });
  return {
    hoje: periodo(pedidos, hoje, agora + 1),
    semanaPassada: periodo(pedidos, hoje - 7 * DIA_MS, hoje - 7 * DIA_MS + decorrido + 1),
    mes: periodo(pedidos, mes, agora + 1),
    mesAnterior: periodo(pedidos, mesAnterior, fimMesAnterior + 1),
    dias
  };
}

/** Variação em % (arredondada); null quando não há base para comparar. */
export const variacao = (atual: number, antes: number) =>
  antes > 0 ? Math.round(((atual - antes) / antes) * 100) : null;
