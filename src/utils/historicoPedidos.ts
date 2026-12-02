import type { OrderFulfillment, StorefrontOrder } from '../types';

/**
 * Histórico de pedidos: os pedidos de um período (dias no horário de Brasília), com busca, situação e tipo de
 * entrega, e o total do que foi vendido. A mesma regra vale no servidor (rota) e nos testes.
 */

export type HistoricoSituacao = 'todos' | 'concluidos' | 'cancelados' | 'andamento';

export type HistoricoFiltro = {
  /** AAAA-MM-DD, inclusive. */
  de: string;
  ate: string;
  busca?: string;
  situacao?: HistoricoSituacao;
  tipo?: 'todos' | OrderFulfillment;
};

export type HistoricoResultado = {
  pedidos: StorefrontOrder[];
  total: { pedidos: number; vendas: number; cancelados: number; ticketMedio: number };
  /** A lista foi cortada no limite (o período tem mais pedidos que isso). */
  cortado: boolean;
};

export const HISTORICO_LIMITE = 500;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
/** Até 92 dias por consulta: o suficiente para um trimestre sem pesar o servidor. */
export const HISTORICO_MAX_DIAS = 92;

const semAcento = (valor: string) => valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

/** Confere o período. Devolve o início e o fim (ms) ou o motivo do erro. */
export function periodoDoHistorico(de: string, ate: string): { inicio: number; fim: number } | { erro: string } {
  if (!DIA.test(de) || !DIA.test(ate) || de > ate) return { erro: 'Escolha um período válido.' };
  // Meia-noite de Brasília, e não a do servidor (em UTC os pedidos da noite cairiam no dia seguinte).
  const inicio = Date.parse(`${de}T00:00:00-03:00`);
  const fim = Date.parse(`${ate}T00:00:00-03:00`) + 86_400_000;
  if (!Number.isFinite(inicio) || !Number.isFinite(fim)) return { erro: 'Escolha um período válido.' };
  if ((fim - inicio) / 86_400_000 > HISTORICO_MAX_DIAS)
    return { erro: `Escolha um período de até ${HISTORICO_MAX_DIAS} dias.` };
  return { inicio, fim };
}

const naSituacao = (pedido: StorefrontOrder, situacao: HistoricoSituacao) =>
  situacao === 'todos' ||
  (situacao === 'concluidos' && pedido.status === 'finished') ||
  (situacao === 'cancelados' && pedido.status === 'cancelled') ||
  (situacao === 'andamento' && pedido.status !== 'finished' && pedido.status !== 'cancelled');

/** Busca: número do pedido (com ou sem #), nome ou telefone do cliente, ou o código do iFood. */
function bate(pedido: StorefrontOrder, busca: string) {
  const termo = semAcento(busca.trim()).replace(/^#/, '');
  if (!termo) return true;
  const digitos = termo.replace(/\D/g, '');
  return (
    String(pedido.orderNumber).includes(termo) ||
    (pedido.ticketNumber !== undefined && String(pedido.ticketNumber) === termo) ||
    semAcento(pedido.customerName).includes(termo) ||
    (digitos.length >= 4 && pedido.customerPhone.replace(/\D/g, '').includes(digitos)) ||
    Boolean(pedido.ifood && semAcento(pedido.ifood.displayId).includes(termo))
  );
}

export function historicoDePedidos(
  pedidos: StorefrontOrder[],
  filtro: HistoricoFiltro
): HistoricoResultado | { erro: string } {
  const periodo = periodoDoHistorico(filtro.de, filtro.ate);
  if ('erro' in periodo) return periodo;
  const situacao = filtro.situacao ?? 'todos';
  const tipo = filtro.tipo ?? 'todos';
  const doPeriodo = pedidos.filter((pedido) => {
    const quando = Date.parse(pedido.createdAt);
    return quando >= periodo.inicio && quando < periodo.fim;
  });
  const filtrados = doPeriodo
    .filter((pedido) => naSituacao(pedido, situacao))
    .filter((pedido) => tipo === 'todos' || pedido.fulfillment === tipo)
    .filter((pedido) => bate(pedido, filtro.busca ?? ''))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.orderNumber - a.orderNumber);
  // O total considera os filtros: "concluídos de entrega" mostra quanto a entrega vendeu.
  const vendidos = filtrados.filter((pedido) => pedido.status !== 'cancelled');
  const vendas = Math.round(vendidos.reduce((soma, pedido) => soma + pedido.total, 0) * 100) / 100;
  return {
    pedidos: filtrados.slice(0, HISTORICO_LIMITE),
    cortado: filtrados.length > HISTORICO_LIMITE,
    total: {
      pedidos: vendidos.length,
      vendas,
      cancelados: filtrados.length - vendidos.length,
      ticketMedio: vendidos.length ? Math.round((vendas / vendidos.length) * 100) / 100 : 0
    }
  };
}
