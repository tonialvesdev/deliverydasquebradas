import type { StorefrontOrder } from '../types';
import { commissionFor } from './marketplace';
import { saoPauloDay } from './orderStatus';

/**
 * Comissão do marketplace: o percentual padrão do app, a regra de cada loja (percentual próprio ou isenção até uma
 * data) e o fechamento de cada mês. A mesma conta no servidor, na Central e nos testes.
 */

/** Regra de comissão de uma loja (guardada na coleção "comissao-lojas"). */
export type RegraDeComissao = {
  id: string;
  businessId: string;
  /** Percentual próprio da loja; sem ele, vale o padrão do app. */
  percentual?: number;
  /** Sem comissão até este dia (AAAA-MM-DD, inclusive): loja nova ou parceira de lançamento. */
  isentoAte?: string;
  atualizadoEm: string;
  por?: string;
};

export type SituacaoDoFechamento = 'aberto' | 'a_cobrar' | 'pago';

/** Situação guardada de um mês de uma loja (coleção "comissao-fechamentos"). */
export type FechamentoGuardado = {
  /** businessId:AAAA-MM */
  id: string;
  businessId: string;
  mes: string;
  situacao: SituacaoDoFechamento;
  cobradoEm?: string;
  pagoEm?: string;
  observacao?: string;
  por?: string;
};

export const NOME_SITUACAO_FECHAMENTO: Record<SituacaoDoFechamento, string> = {
  aberto: 'Em aberto',
  a_cobrar: 'Cobrado',
  pago: 'Pago'
};

/** Percentual que vale para a loja neste dia. */
export function percentualDaLoja(
  padrao: number,
  regra: Pick<RegraDeComissao, 'percentual' | 'isentoAte'> | undefined,
  dia: string
) {
  if (regra?.isentoAte && dia <= regra.isentoAte) return 0;
  return regra?.percentual ?? padrao;
}

/** Comissão de um pedido do app: usa o percentual gravado no pedido; nos antigos, a regra de hoje. */
export function comissaoDoPedido(
  pedido: Pick<StorefrontOrder, 'subtotal' | 'discount' | 'createdAt' | 'commissionPercent'>,
  padrao: number,
  regra?: Pick<RegraDeComissao, 'percentual' | 'isentoAte'>
) {
  const percentual = pedido.commissionPercent ?? percentualDaLoja(padrao, regra, saoPauloDay(pedido.createdAt));
  return commissionFor(pedido.subtotal, pedido.discount, percentual);
}

/** Mês (AAAA-MM) do pedido no horário de Brasília. */
export const mesDoPedido = (iso: string) => saoPauloDay(iso).slice(0, 7);

/** O mês anterior e o seguinte (AAAA-MM). */
export function mesVizinho(mes: string, passo: -1 | 1) {
  const [ano, numero] = mes.split('-').map(Number);
  const data = new Date(Date.UTC(ano, numero - 1 + passo, 1));
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const NOME_DO_MES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro'
];
export const mesPorExtenso = (mes: string) => {
  const [ano, numero] = mes.split('-').map(Number);
  return `${NOME_DO_MES[numero - 1]} de ${ano}`;
};

export type LinhaDoFechamento = {
  businessId: string;
  nome: string;
  pedidos: number;
  vendas: number;
  comissao: number;
  situacao: SituacaoDoFechamento;
  cobradoEm?: string;
  pagoEm?: string;
};

const centavos = (valor: number) => Math.round(valor * 100) / 100;

/**
 * Fechamento de um mês: por loja, os pedidos do app (sem cancelados), as vendas e a comissão, com a situação
 * guardada (em aberto, cobrado, pago). Só entram lojas com pedido do app no mês.
 */
export function fechamentoDoMes(
  mes: string,
  pedidos: StorefrontOrder[],
  nomes: Map<string, string>,
  padrao: number,
  regras: Map<string, RegraDeComissao>,
  guardados: FechamentoGuardado[]
): LinhaDoFechamento[] {
  const linhas = new Map<string, LinhaDoFechamento>();
  for (const pedido of pedidos) {
    if (!pedido.marketplace || pedido.status === 'cancelled' || mesDoPedido(pedido.createdAt) !== mes) continue;
    const linha = linhas.get(pedido.businessId) ?? {
      businessId: pedido.businessId,
      nome: nomes.get(pedido.businessId) ?? 'Loja removida',
      pedidos: 0,
      vendas: 0,
      comissao: 0,
      situacao: 'aberto' as SituacaoDoFechamento
    };
    linha.pedidos += 1;
    linha.vendas = centavos(linha.vendas + pedido.total);
    linha.comissao = centavos(linha.comissao + comissaoDoPedido(pedido, padrao, regras.get(pedido.businessId)));
    linhas.set(pedido.businessId, linha);
  }
  for (const guardado of guardados) {
    const linha = linhas.get(guardado.businessId);
    if (!linha || guardado.mes !== mes) continue;
    linha.situacao = guardado.situacao;
    if (guardado.cobradoEm) linha.cobradoEm = guardado.cobradoEm;
    if (guardado.pagoEm) linha.pagoEm = guardado.pagoEm;
  }
  return [...linhas.values()].sort((a, b) => b.comissao - a.comissao || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Planilha (CSV com ;) do fechamento, para abrir no Excel. */
export function fechamentoEmCsv(mes: string, linhas: LinhaDoFechamento[]) {
  const numero = (valor: number) => valor.toFixed(2).replace('.', ',');
  const texto = (valor: string) => `"${valor.replace(/"/g, '""')}"`;
  const cabecalho = ['Mês', 'Loja', 'Pedidos pelo app', 'Vendas (R$)', 'Comissão (R$)', 'Situação'].join(';');
  const corpo = linhas.map((linha) =>
    [
      mes,
      texto(linha.nome),
      linha.pedidos,
      numero(linha.vendas),
      numero(linha.comissao),
      NOME_SITUACAO_FECHAMENTO[linha.situacao]
    ].join(';')
  );
  return `﻿${[cabecalho, ...corpo].join('\r\n')}\r\n`;
}
