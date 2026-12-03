import type { Business, StorefrontOrder } from '../../src/types';
import {
  fechamentoDoMes,
  mesDoPedido,
  percentualDaLoja,
  type FechamentoGuardado,
  type RegraDeComissao,
  type SituacaoDoFechamento
} from '../../src/utils/comissao';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { DEFAULT_MARKETPLACE_CONFIG, type MarketplaceConfig } from '../../src/utils/marketplace';
import { mutateCollection, readCollection } from '../database/repository';

/** Regras de comissão por loja e fechamento mensal (o que a equipe cobra de cada loja). */

const REGRAS = 'comissao-lojas';
const FECHAMENTOS = 'comissao-fechamentos';
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function regrasDeComissao() {
  const lista = await readCollection<RegraDeComissao>(REGRAS);
  return new Map(lista.map((regra) => [regra.businessId, regra]));
}

/** Percentual padrão do app (Central → App e comissão). Lido aqui direto, sem passar pelo serviço do marketplace. */
async function percentualPadrao() {
  const [config] = await readCollection<MarketplaceConfig>('marketplace-config');
  return config?.commissionPercent ?? DEFAULT_MARKETPLACE_CONFIG.commissionPercent;
}

/** Percentual que vale agora para um pedido novo do app nesta loja (fica gravado no pedido). */
export async function percentualParaPedidoNovo(businessId: string, agora = new Date()) {
  const [padrao, regras] = await Promise.all([percentualPadrao(), regrasDeComissao()]);
  const regra = regras.get(businessId);
  return percentualDaLoja(padrao, regra, saoPauloDay(agora));
}

/** Regra da loja: percentual próprio (ou null = padrão) e isenção até um dia (ou null = sem isenção). */
export async function salvarRegra(
  businessId: string,
  dados: { percentual?: unknown; isentoAte?: unknown },
  por: string
): Promise<RegraDeComissao | null | { erro: string }> {
  // Sem percentual (ausente, vazio ou null) vale o padrão do app.
  const percentual =
    dados.percentual === undefined || dados.percentual === null || dados.percentual === ''
      ? undefined
      : Number(dados.percentual);
  if (percentual !== undefined && (!Number.isFinite(percentual) || percentual < 0 || percentual > 50))
    return { erro: 'O percentual vai de 0 a 50.' };
  const isentoAte = typeof dados.isentoAte === 'string' && dados.isentoAte ? dados.isentoAte : undefined;
  if (isentoAte && !DIA.test(isentoAte)) return { erro: 'Data de isenção inválida.' };
  const regra: RegraDeComissao = {
    id: businessId,
    businessId,
    ...(percentual !== undefined ? { percentual: Math.round(percentual * 10) / 10 } : {}),
    ...(isentoAte ? { isentoAte } : {}),
    atualizadoEm: new Date().toISOString(),
    por
  };
  const vazia = regra.percentual === undefined && !regra.isentoAte;
  await mutateCollection<RegraDeComissao, true>(REGRAS, (itens) => ({
    items: [...itens.filter((item) => item.businessId !== businessId), ...(vazia ? [] : [regra])],
    result: true
  }));
  return vazia ? null : regra;
}

/** Mês corrente (AAAA-MM) em Brasília: ainda não fecha. */
export const mesAtual = (agora = new Date()) => saoPauloDay(agora).slice(0, 7);

export async function fechamento(mes: string, padrao: number, agora = new Date()) {
  if (!MES.test(mes)) return { erro: 'Mês inválido.' };
  const [pedidos, negocios, regras, guardados] = await Promise.all([
    readCollection<StorefrontOrder>('storefront-orders'),
    readCollection<Business>('businesses'),
    regrasDeComissao(),
    readCollection<FechamentoGuardado>(FECHAMENTOS)
  ]);
  const doMes = pedidos.filter((pedido) => pedido.marketplace && mesDoPedido(pedido.createdAt) === mes);
  const linhas = fechamentoDoMes(
    mes,
    doMes,
    new Map(negocios.map((negocio) => [negocio.id, negocio.name])),
    padrao,
    regras,
    guardados.filter((item) => item.mes === mes)
  );
  const soma = (campo: 'pedidos' | 'vendas' | 'comissao') =>
    Math.round(linhas.reduce((total, linha) => total + linha[campo], 0) * 100) / 100;
  const pago = linhas.filter((linha) => linha.situacao === 'pago').reduce((total, linha) => total + linha.comissao, 0);
  return {
    mes,
    fechado: mes < mesAtual(agora),
    linhas,
    total: {
      pedidos: soma('pedidos'),
      vendas: soma('vendas'),
      comissao: soma('comissao'),
      recebido: Math.round(pago * 100) / 100,
      aReceber: Math.round((soma('comissao') - pago) * 100) / 100
    }
  };
}

/** Marca o mês de uma loja como em aberto, cobrado ou pago (só meses já encerrados). */
export async function marcarFechamento(
  businessId: string,
  mes: string,
  situacao: SituacaoDoFechamento,
  por: string,
  agora = new Date()
) {
  if (!MES.test(mes)) return { erro: 'Mês inválido.' };
  if (mes >= mesAtual(agora))
    return { erro: 'O mês ainda não terminou: a comissão só é cobrada depois do fechamento.' };
  const momento = agora.toISOString();
  return mutateCollection<FechamentoGuardado, FechamentoGuardado>(FECHAMENTOS, (itens) => {
    const id = `${businessId}:${mes}`;
    const anterior = itens.find((item) => item.id === id);
    const proximo: FechamentoGuardado = {
      id,
      businessId,
      mes,
      situacao,
      ...(situacao !== 'aberto' ? { cobradoEm: anterior?.cobradoEm ?? momento } : {}),
      ...(situacao === 'pago' ? { pagoEm: momento } : {}),
      por
    };
    return { items: [...itens.filter((item) => item.id !== id), proximo], result: proximo };
  });
}
