import type { StorefrontOrder } from '../types';

/**
 * Painel operacional do Início: vendas, ticket médio, cancelamentos e nota do período escolhido, comparados com o
 * período anterior do mesmo tamanho (ex.: últimos 7 dias contra os 7 dias antes deles).
 */
export interface NumerosDoPeriodo {
  vendas: number;
  pedidos: number;
  ticketMedio: number;
  valorCancelado: number;
  cancelados: number;
  /** % dos pedidos do período que foram cancelados. */
  taxaCancelamento: number;
  /** Média das avaliações dadas no período (null: ninguém avaliou). */
  nota: number | null;
  avaliacoes: number;
  /** Pedidos que vieram pela vitrine do app. */
  pedidosPeloApp: number;
}

export interface PainelOperacional {
  dias: number;
  atual: NumerosDoPeriodo;
  anterior: NumerosDoPeriodo;
  /** Variação em % de cada número (null: sem base para comparar). */
  variacao: Record<keyof NumerosDoPeriodo, number | null>;
}

const DIA = 86_400_000;
const centavos = (valor: number) => Math.round(valor * 100) / 100;

export function numerosDoPeriodo(pedidos: StorefrontOrder[], inicio: number, fim: number): NumerosDoPeriodo {
  const doPeriodo = pedidos.filter((pedido) => {
    const quando = Date.parse(pedido.createdAt);
    return quando >= inicio && quando < fim;
  });
  const validos = doPeriodo.filter((pedido) => pedido.status !== 'cancelled');
  const cancelados = doPeriodo.filter((pedido) => pedido.status === 'cancelled');
  const vendas = validos.reduce((soma, pedido) => soma + pedido.total, 0);
  const notas = pedidos
    .map((pedido) => pedido.review)
    .filter((review): review is NonNullable<typeof review> => {
      if (!review) return false;
      const quando = Date.parse(review.createdAt);
      return quando >= inicio && quando < fim;
    })
    .map((review) => review.rating);
  return {
    vendas: centavos(vendas),
    pedidos: validos.length,
    ticketMedio: validos.length ? centavos(vendas / validos.length) : 0,
    valorCancelado: centavos(cancelados.reduce((soma, pedido) => soma + pedido.total, 0)),
    cancelados: cancelados.length,
    taxaCancelamento: doPeriodo.length ? Math.round((cancelados.length / doPeriodo.length) * 1000) / 10 : 0,
    nota: notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : null,
    avaliacoes: notas.length,
    pedidosPeloApp: validos.filter((pedido) => pedido.marketplace).length
  };
}

function variacaoDe(atual: number | null, anterior: number | null) {
  if (atual === null || anterior === null || anterior === 0) return null;
  return Math.round(((atual - anterior) / Math.abs(anterior)) * 1000) / 10;
}

export function painelOperacional(pedidos: StorefrontOrder[], dias: number, agora = Date.now()): PainelOperacional {
  const fim = agora;
  const inicio = fim - dias * DIA;
  const atual = numerosDoPeriodo(pedidos, inicio, fim);
  const anterior = numerosDoPeriodo(pedidos, inicio - dias * DIA, inicio);
  const variacao = Object.fromEntries(
    (Object.keys(atual) as (keyof NumerosDoPeriodo)[]).map((chave) => [
      chave,
      variacaoDe(atual[chave], anterior[chave])
    ])
  ) as PainelOperacional['variacao'];
  return { dias, atual, anterior, variacao };
}

/** Para cada número: subir é bom ou ruim? (cancelamento subindo é ruim) */
export const SUBIR_E_BOM: Record<keyof NumerosDoPeriodo, boolean> = {
  vendas: true,
  pedidos: true,
  ticketMedio: true,
  valorCancelado: false,
  cancelados: false,
  taxaCancelamento: false,
  nota: true,
  avaliacoes: true,
  pedidosPeloApp: true
};
