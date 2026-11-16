import type { Business, StorefrontOrder, WhatsAppMessage } from '../../../src/types';
import type { DEFAULT_AGENT_AI } from '../../../src/utils/agentesIA';
import { complaintEvidence } from '../../../src/utils/reclamacoes';
import { MENU_CLASSES } from '../../../src/utils/engenhariaCardapio';
import { readCollectionBy } from '../../database/repository';
import { demandForecastFor, menuEngineeringFor } from '../relatorios';

/**
 * Análises prontas da Equipe de IA: o sistema separa e calcula os dados, e o agente certo explica e recomenda.
 * Cada análise diz se leva texto escrito por clientes (`personal`): esse material, mesmo sem nome e telefone,
 * não vai para IA que processa fora do Brasil (AGGREGATE_ONLY_PROVIDERS).
 */

export type AnalysisKind = 'reclamacoes' | 'cardapio' | 'previsao';
type Agent = keyof typeof DEFAULT_AGENT_AI;

export const ANALYSES: Record<AnalysisKind, { agent: Agent; personal: boolean }> = {
  reclamacoes: { agent: 'leo', personal: true },
  // Só nomes de pratos e números: pode ir para qualquer IA.
  cardapio: { agent: 'bruno', personal: false },
  previsao: { agent: 'bruno', personal: false }
};

export const isAnalysisKind = (value: string): value is AnalysisKind => Object.hasOwn(ANALYSES, value);

export type AnalysisInput = { empty: string } | { context: string; question: string; counts: Record<string, number> };

const COMPLAINTS_TASK = `Tarefa: achar o que está gerando reclamação nesta loja e dizer o que fazer.
Formato da resposta:
1. Os até 3 problemas que mais se repetem, do mais frequente para o menos. Para cada um: o padrão em uma frase (o quê, quando, em que tipo de pedido), quantas vezes aparece nos dados e um exemplo curto entre aspas.
2. Para cada problema, uma ação prática para a cozinha, a entrega ou o atendimento.
3. Se houver cliente que merece um contato de desculpas, diga o perfil (ex.: "quem deu nota 1 no sábado") — nunca invente nome.
Regras: só use o que está nos dados. Se os dados forem poucos para afirmar um padrão, diga isso. Não repita os dados inteiros.`;

const MENU_TASK = `Tarefa: engenharia de cardápio. Os quadrantes já foram calculados pelo sistema; não recalcule.
Formato da resposta:
1. Resumo em 2 frases: quanto da margem vem das Estrelas e qual o maior risco do cardápio hoje.
2. Até 5 ações em ordem de impacto no lucro, cada uma com o prato, o que fazer e por quê (com o número que justifica). Use o que se faz em cada quadrante: Estrela = proteger; Burro de carga = subir preço aos poucos, reduzir custo ou combo; Quebra-cabeça = dar visibilidade (foto, posição, sugestão no atendimento, Reel da Lia); Abacaxi = reformular ou tirar.
3. Se houver pratos vendidos sem ficha técnica com muitas vendas, peça para cadastrar a ficha deles primeiro.
Seja específico com os nomes dos pratos. Não invente preço novo exato: sugira faixa (ex.: subir 5% a 10%).`;

const FORECAST_TASK = `Tarefa: preparar a semana. A previsão já foi calculada pelo sistema; não recalcule.
Formato da resposta:
1. Os dias de pico e os mais fracos, com o número previsto.
2. O que comprar primeiro (o que acaba antes) e o que pode esperar, se houver lista de insumos.
3. Uma sugestão de escala (mais gente na cozinha e na entrega nos picos) e uma ideia para o dia mais fraco.
Lembre que é média das últimas semanas: feriado, jogo ou chuva mudam o movimento.`;

export async function analysisInput(kind: AnalysisKind, business: Business, days: number): Promise<AnalysisInput> {
  if (kind === 'reclamacoes') {
    const [orders, messages] = await Promise.all([
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id)
    ]);
    const evidence = complaintEvidence({ orders, messages, days });
    if (!evidence.lines.length)
      return {
        empty: `Nenhuma avaliação baixa, cancelamento ou conversa passada para a equipe nos últimos ${days} dias. Nada a analisar por enquanto.`
      };
    return {
      context: [
        'Dados da loja',
        `Loja: ${business.name}. Período: últimos ${days} dias. Pedidos no período: ${evidence.counts.orders}.`,
        'Dados de clientes já sem nome, telefone, e-mail e CPF.',
        ...evidence.lines
      ].join('\n'),
      question: COMPLAINTS_TASK,
      counts: evidence.counts
    };
  }
  if (kind === 'cardapio') {
    const report = await menuEngineeringFor(business.id, days);
    if (!report.rows.length)
      return {
        empty:
          'Para a engenharia de cardápio, cadastre a ficha técnica (custo) dos pratos em Estoque e CMV. Sem custo, não dá para saber a margem.'
      };
    const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    return {
      context: [
        'Dados da loja',
        `Loja: ${business.name}. Período: ${report.from} a ${report.to} (pedidos concluídos).`,
        `Corte de popularidade: ${report.popularityCut} unidades (70% da média por prato). Corte de margem: ${brl(report.marginCut)} por unidade (média ponderada).`,
        'Pratos (quadrante · vendidos · % das vendas · margem por unidade · margem total):',
        ...report.rows.map(
          (row) =>
            `- ${row.name} [${row.category}]: ${MENU_CLASSES[row.className].label} · ${row.quantity} · ${row.mixPercent}% · ${brl(row.unitMargin)} · ${brl(row.totalMargin)}`
        ),
        report.withoutRecipe.length
          ? `Vendidos sem ficha técnica (fora da matriz): ${report.withoutRecipe
              .slice(0, 15)
              .map((item) => `${item.name} (${item.quantity})`)
              .join(', ')}.`
          : ''
      ]
        .filter(Boolean)
        .join('\n'),
      question: MENU_TASK,
      counts: { products: report.rows.length, withoutRecipe: report.withoutRecipe.length }
    };
  }
  if (kind === 'previsao') {
    const forecast = await demandForecastFor(business.id);
    if (!forecast.weeks)
      return {
        empty:
          'Ainda não há uma semana inteira de pedidos no sistema para prever os próximos dias. Volte depois da primeira semana de vendas.'
      };
    const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    return {
      context: [
        'Dados da loja',
        `Loja: ${business.name}. Previsão por média do mesmo dia da semana nas últimas ${forecast.weeks} semana(s), sem feriado nem clima.`,
        'Próximos dias (pedidos · faturamento):',
        ...forecast.days.map((day) => `- ${day.weekday} ${day.day}: ${day.orders} · ${brl(day.revenue)}`),
        `Pratos previstos na semana: ${forecast.products
          .slice(0, 15)
          .map((item) => `${item.name} ${item.quantity}`)
          .join(', ')}.`,
        forecast.hasRecipes
          ? `Insumos (necessário na semana · em estoque · comprar): ${forecast.shopping
              .slice(0, 20)
              .map((item) => `${item.name} ${item.need} ${item.unit} · ${item.stock} · ${item.buy}`)
              .join('; ')}.`
          : 'A loja ainda não cadastrou fichas técnicas: sem lista de insumos.'
      ].join('\n'),
      question: FORECAST_TASK,
      counts: { days: forecast.days.length, toBuy: forecast.shopping.filter((item) => item.buy > 0).length }
    };
  }
  return { empty: 'Análise desconhecida.' };
}
