import type { Business, Customer, Order, Product } from '../../types';
import { analyzeOrders } from './orders';

export type IssueSeverity = 'atencao' | 'erro';

export interface CoherenceIssue {
  /** Campo com problema, para destacar no formulário de edição. */
  field?: string;
  severity: IssueSeverity;
  message: string;
  /** O que fazer com a informação, quando há uma correção clara. */
  suggestion?: string;
}

const moeda = (valor: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
    .format(valor)
    .replace(/\u00a0/g, ' ');

const TOLERANCIA_TICKET = 0.15;
const PISO_INVESTIMENTO_MENSAL = 800;
const PISO_RECEITA_ANUNCIO = 25000;
const MINIMO_PEDIDOS_PARA_PADRAO = 30;

/**
 * Confere se os números informados fazem sentido entre si.
 *
 * Ninguém digita dado errado de propósito, mas é comum: faturamento arredondado
 * "de cabeça", pedidos estimados, ticket médio de outro mês. Sem esta checagem, o
 * diagnóstico inteiro sai torto — e o dono perde a confiança no score na primeira
 * vez que percebe a incoerência.
 */
export function checkBusinessCoherence(
  business: Business,
  products: Product[] = [],
  customers: Customer[] = [],
  orders: Order[] = []
): CoherenceIssue[] {
  const problemas: CoherenceIssue[] = [];
  const { averageTicket, monthlyOrders, monthlyRevenue, monthlyAdsInvestment } = business;

  const temTicket = Number.isFinite(averageTicket) && averageTicket > 0;
  const temPedidos = Number.isFinite(monthlyOrders) && monthlyOrders > 0;
  const temReceita = Number.isFinite(monthlyRevenue) && monthlyRevenue > 0;

  // 1. ticket × pedidos versus faturamento declarado
  if (temTicket && temPedidos && temReceita) {
    const calculado = averageTicket * monthlyOrders;
    const diferenca = Math.abs(calculado - monthlyRevenue) / monthlyRevenue;

    if (diferenca > TOLERANCIA_TICKET) {
      const maior = calculado > monthlyRevenue;
      problemas.push({
        field: maior ? 'monthlyRevenue' : 'averageTicket',
        severity: maior ? 'erro' : 'atencao',
        message: `${monthlyOrders} pedidos com ticket de ${moeda(averageTicket)} dão ${moeda(calculado)}, mas o faturamento informado é ${moeda(monthlyRevenue)} (${Math.round(diferenca * 100)}% de diferença).`,
        suggestion: maior
          ? `Confira o faturamento mensal: pelo ticket e pelo volume, o esperado seria perto de ${moeda(calculado)}.`
          : `Confira o ticket médio ou o número de pedidos. Se o faturamento estiver certo, seu ticket real é perto de ${moeda(monthlyRevenue / monthlyOrders)}.`
      });
    }
  }

  // 2. volume de pedidos por dia acima do plausível para delivery
  if (temPedidos && monthlyOrders / 30 > 400) {
    problemas.push({
      field: 'monthlyOrders',
      severity: 'atencao',
      message: `São cerca de ${Math.round(monthlyOrders / 30)} pedidos por dia. Isso é muito acima do normal para um delivery e costuma ser erro de digitação.`,
      suggestion: 'Confirme se o número é de pedidos por mês (e não por ano, ou o total de pratos vendidos).'
    });
  }

  // 3. investimento em anúncios sem escala para isso
  if (
    Number.isFinite(monthlyAdsInvestment) &&
    monthlyAdsInvestment > 0 &&
    temReceita &&
    monthlyRevenue < PISO_RECEITA_ANUNCIO &&
    monthlyAdsInvestment >= PISO_INVESTIMENTO_MENSAL
  ) {
    problemas.push({
      field: 'monthlyAdsInvestment',
      severity: 'atencao',
      message: `Investir ${moeda(monthlyAdsInvestment)} por mês com faturamento de ${moeda(monthlyRevenue)} consome ${Math.round((monthlyAdsInvestment / monthlyRevenue) * 100)}% da receita em anúncios.`,
      suggestion:
        'Vale revisar o retorno antes de manter esse valor: o saudável costuma ficar entre 5% e 10% do faturamento.'
    });
  }

  // 4. canais de venda
  const canais = [business.mainSalesChannel, ...(business.secondarySalesChannels ?? [])].filter(
    (canal) => String(canal ?? '').trim().length > 0
  );
  if (canais.length === 0) {
    problemas.push({
      field: 'mainSalesChannel',
      severity: 'erro',
      message: 'Nenhum canal de venda foi informado.',
      suggestion: 'Sem saber por onde você vende, não é possível avaliar sua dependência de marketplace.'
    });
  } else if (canais.length === 1) {
    problemas.push({
      field: 'mainSalesChannel',
      severity: 'atencao',
      message: `100% dos pedidos passam por um único canal (${canais[0]}).`,
      suggestion:
        'Uma mudança de taxa ou de política desse canal afeta todo o faturamento. Um canal direto reduz esse risco.'
    });
  }

  // 5. presença digital
  if (!String(business.instagram ?? '').trim() && !String(business.website ?? '').trim()) {
    problemas.push({
      severity: 'atencao',
      message: 'Sem Instagram nem site informados.',
      suggestion: 'Quem procura seu delivery na internet não encontra uma vitrine sua.'
    });
  }

  // 6. base de clientes para leitura de recompra
  const clientesDoNegocio = customers.filter((cliente) => cliente.businessId === business.id);
  if (clientesDoNegocio.length === 0 && !orders.some((pedido) => pedido.businessId === business.id)) {
    problemas.push({
      severity: 'atencao',
      message: 'Ainda não há clientes nem histórico de pedidos para este negócio.',
      suggestion: 'As notas de fidelização e oferta ficam no valor neutro até existir uma base para analisar.'
    });
  }

  // 7. catálogo
  if (products.length === 0) {
    problemas.push({
      severity: 'atencao',
      message: 'Nenhum produto cadastrado no cardápio.',
      suggestion: 'A nota de oferta considera o cardápio: sem produtos, ela fica no valor padrão.'
    });
  }

  // 8. segmento
  if (!String(business.segment ?? '').trim()) {
    problemas.push({
      field: 'segment',
      severity: 'atencao',
      message: 'Segmento do negócio não informado.',
      suggestion: 'O segmento define a comparação usada como referência.'
    });
  }

  // 9. dados de pedidos insuficientes para concluir padrões
  const insights = analyzeOrders(
    orders.filter((pedido) => pedido.businessId === business.id),
    clientesDoNegocio
  );
  if (insights && insights.totalOrders < MINIMO_PEDIDOS_PARA_PADRAO) {
    problemas.push({
      severity: 'atencao',
      message: `Só há ${insights.totalOrders} pedido${insights.totalOrders === 1 ? '' : 's'} nos últimos ${insights.days} dias.`,
      suggestion:
        'Com pouco movimento, a leitura de dias e horários fica imprecisa — dá para tirar conclusões a partir de ~30 pedidos.'
    });
  }

  return problemas;
}
