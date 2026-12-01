import type {
  AbandonedCheckout,
  Business,
  Coupon,
  MenuProduct,
  StorefrontOrder,
  StorefrontSettings
} from '../../../src/types';
import { phoneKey } from '../../../src/utils/crm';
import type { AgentId } from '../../../src/types';
import { menuFor } from '../../../src/utils/cardapio';
import { cmvReport, type Ingredient, type Recipe } from '../../../src/utils/estoque';
import { saoPauloDay } from '../../../src/utils/orderStatus';
import { readCollectionBy } from '../../database/repository';
import { menuCategories } from '../menuCategories';
import { INGREDIENTS, RECIPES } from '../stock';
import type { ChatTurn } from './providers';

/**
 * O que cada agente da Equipe de IA sabe e como responde. O contexto leva só dados da loja e números
 * agregados: nunca nome, telefone ou endereço de cliente (alguns fornecedores processam fora do Brasil).
 */

const DAY = 86_400_000;
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : '0%');

const COMMON = `Você faz parte da Equipe de IA do Delivery das Quebradas, um sistema de delivery. Fala com o dono ou a equipe da loja (nunca com o cliente final).
Regras:
- Responda em português do Brasil, direto e prático. Frases curtas. Use listas quando ajudar.
- Use só os números do bloco "Dados da loja". Nunca invente número, preço, prazo ou resultado. Se faltar dado, diga o que falta.
- Não peça nem mencione dados pessoais de clientes.
- Se a pergunta fugir da sua área, diga em uma frase e sugira o agente certo da equipe.`;

const ROLES: Partial<Record<AgentId, string>> = {
  leo: `Você é o Leo, de Vendas. Ajuda a converter conversas em pedidos: escreve mensagens de WhatsApp prontas para copiar (curtas, amigáveis, com chamada para ação), follow-ups para quem não finalizou, respostas a objeções (preço, demora, taxa de entrega) e ofertas para aumentar o ticket. Ao escrever uma mensagem para cliente, entregue o texto pronto entre aspas e no máximo 3 variações.`,
  lia: `Você é a Lia, de Criativos. Cria conceitos de anúncio, roteiros curtos de vídeo (até 30 s, com cenas numeradas), legendas e direção de fotos para os produtos do cardápio. Quando sugerir uma imagem, termine com uma linha "Prompt para gerar a imagem:" seguida de uma descrição visual em português, objetiva, que caiba em 3 linhas (prato, enquadramento, luz, fundo, texto que deve aparecer na arte, se houver).`,
  nina: `Você é a Nina, de Fidelização. Ajuda a loja a fazer o cliente voltar: quem sumiu, quem pediu só uma vez, quem é fiel. Sugere ações práticas com o que o sistema já tem (cupom de "volte a pedir" e de segundo pedido em Mensagens para clientes → Automáticas, cupom de primeira compra em Cupons, campanhas em Mensagens para clientes → Campanhas) e escreve as mensagens prontas para copiar, curtas e com chamada para ação. Diga sempre qual tela usar (ex.: Mensagens para clientes → Automáticas). O cashback está em pausa: não sugira. Nunca prometa desconto que a loja não aprovou: sugira o valor e deixe a decisão com ela.`,
  bruno: `Você é o Bruno, do Financeiro. Interpreta os números já calculados pelo sistema: faturamento, ticket médio, cancelamentos, formas de pagamento, descontos, CMV e margem. Aponta onde o dinheiro está escapando e o que fazer, em ordem de impacto. Não refaça contas que o sistema já fez; se precisar de uma conta nova, mostre a fórmula com os números usados.`
};

type Data = { business: Business; orders: StorefrontOrder[]; products: MenuProduct[] };

async function loadData(business: Business): Promise<Data> {
  const [orders, products] = await Promise.all([
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
    readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
  ]);
  return { business, orders, products };
}

function storeBlock(
  { business, products }: Data,
  categories: Awaited<ReturnType<typeof menuCategories>>,
  withDescriptions: boolean
) {
  const menu = menuFor(products, categories, 'storefront');
  const lines = menu.slice(0, 120).map((product) => {
    const price = product.optionGroups?.length ? `a partir de ${brl(product.price)}` : brl(product.price);
    const extra = withDescriptions && product.description ? ` — ${product.description.slice(0, 140)}` : '';
    return `- [${product.category}] ${product.name}: ${price}${product.soldOut ? ' (esgotado)' : ''}${extra}`;
  });
  return [
    `Loja: ${business.name}${business.segment ? ` (${business.segment})` : ''}${business.city ? `, ${business.city}` : ''}.`,
    `Cardápio à venda agora (${menu.length} itens${menu.length > 120 ? ', mostrando 120' : ''}):`,
    ...lines
  ].join('\n');
}

/** Números agregados de um período: pedidos, faturamento, ticket, cancelamentos, pagamento e descontos. */
function periodNumbers(orders: StorefrontOrder[], from: number, to: number) {
  const inPeriod = orders.filter((order) => {
    const at = Date.parse(order.createdAt);
    return at >= from && at < to;
  });
  const valid = inPeriod.filter((order) => order.status !== 'cancelled');
  const revenue = valid.reduce((sum, order) => sum + order.total, 0);
  const by = (pick: (order: StorefrontOrder) => string) =>
    [...valid.reduce((map, order) => map.set(pick(order), (map.get(pick(order)) ?? 0) + 1), new Map<string, number>())]
      .map(([name, count]) => `${name} ${pct(count, valid.length)}`)
      .join(', ');
  return {
    orders: valid.length,
    cancelled: inPeriod.length - valid.length,
    revenue,
    ticket: valid.length ? revenue / valid.length : 0,
    deliveryFees: valid.reduce((sum, order) => sum + (order.deliveryFee ?? 0), 0),
    discounts: valid.reduce((sum, order) => sum + (order.discount ?? 0), 0),
    cashback: valid.reduce((sum, order) => sum + (order.cashbackUsed ?? 0), 0),
    payments: by(
      (order) => ({ pix: 'Pix', card: 'cartão', cash: 'dinheiro' })[order.payment as string] ?? String(order.payment)
    ),
    channels: by((order) =>
      order.fulfillment === 'delivery' ? 'entrega' : order.fulfillment === 'pickup' ? 'retirada' : 'mesa'
    )
  };
}

function numbersBlock(title: string, numbers: ReturnType<typeof periodNumbers>) {
  return [
    `${title}: ${numbers.orders} pedidos, ${brl(numbers.revenue)} de faturamento, ticket médio ${brl(numbers.ticket)}.`,
    `  Cancelados: ${numbers.cancelled} (${pct(numbers.cancelled, numbers.orders + numbers.cancelled)} dos pedidos).`,
    `  Pagamento: ${numbers.payments || 'sem pedidos'}. Forma: ${numbers.channels || 'sem pedidos'}.`,
    `  Taxas de entrega: ${brl(numbers.deliveryFees)}. Descontos de cupom: ${brl(numbers.discounts)}. Cashback usado: ${brl(numbers.cashback)}.`
  ].join('\n');
}

/**
 * Fidelização (Nina): só números agregados dos clientes, pelo telefone de cada pedido (nada de nome ou número).
 */
async function loyaltyBlock(business: Business, data: Data, at: number) {
  const byCustomer = new Map<string, number[]>();
  for (const order of data.orders) {
    if (order.status === 'cancelled') continue;
    const key = phoneKey(order.customerPhone ?? '');
    if (key.length < 10) continue;
    byCustomer.set(key, [...(byCustomer.get(key) ?? []), Date.parse(order.createdAt)]);
  }
  const customers = [...byCustomer.values()].map((times) => times.sort((a, b) => a - b));
  const lastOf = (times: number[]) => times[times.length - 1];
  const since = (days: number) => at - days * DAY;
  const gaps = customers
    .filter((times) => times.length > 1)
    .flatMap((times) => times.slice(1).map((time, index) => (time - times[index]) / DAY));
  const [settings] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id);
  const coupons = (await readCollectionBy<Coupon>('coupons', 'businessId', business.id)).filter(
    (coupon) => coupon.active
  );
  const automations = (
    await readCollectionBy<{ kinds?: Record<string, { enabled?: boolean }> }>(
      'crm-automation-settings',
      'businessId',
      business.id
    )
  )[0]?.kinds;
  const on = (kind: string) => (automations?.[kind]?.enabled ? 'ligada' : 'desligada');
  return [
    `Clientes (pelo telefone dos pedidos): ${customers.length} no total.`,
    `  Novos nos últimos 30 dias (primeiro pedido): ${customers.filter((times) => times[0] >= since(30)).length}.`,
    `  Pediram só uma vez: ${customers.filter((times) => times.length === 1).length}. Pediram 3 vezes ou mais: ${customers.filter((times) => times.length >= 3).length}.`,
    `  Sumidos (último pedido): 30 a 60 dias atrás ${customers.filter((times) => lastOf(times) < since(30) && lastOf(times) >= since(60)).length}; 60 a 90 dias ${customers.filter((times) => lastOf(times) < since(60) && lastOf(times) >= since(90)).length}; mais de 90 dias ${customers.filter((times) => lastOf(times) < since(90)).length}.`,
    `  Intervalo médio entre pedidos de quem volta: ${gaps.length ? `${Math.round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length)} dias` : 'sem dados ainda'}.`,
    `Cashback: ${settings?.cashbackEnabled ? `ligado, ${settings.cashbackPercent ?? 0}% do valor dos produtos` : 'desligado'}.`,
    `Cupons ativos: ${coupons.length}${coupons.some((coupon) => coupon.firstOrderOnly) ? ' (inclui um de primeira compra)' : ''}.`,
    `Automações: "cliente sumido" ${on('reactivation')}, "segundo pedido" ${on('second_order')}, "pedir avaliação" ${on('review_request')}.`
  ].join('\n');
}

/** Bloco "Dados da loja" de cada agente (só o que ele precisa). */
export async function agentContext(agent: AgentId, business: Business, now = new Date()): Promise<string> {
  const data = await loadData(business);
  const categories = await menuCategories(business.id, data.products);
  const at = now.getTime();
  const last30 = periodNumbers(data.orders, at - 30 * DAY, at);
  const parts = ['Dados da loja', storeBlock(data, categories, agent === 'lia')];

  if (agent === 'leo') {
    const checkouts = await readCollectionBy<AbandonedCheckout>('abandoned-checkouts', 'businessId', business.id);
    const open = checkouts.filter((item) => item.status === 'open' && at - Date.parse(item.updatedAt) < 7 * DAY);
    parts.push(numbersBlock('Últimos 30 dias', last30));
    parts.push(
      `Carrinhos abandonados nos últimos 7 dias (sem finalizar): ${open.length}, somando ${brl(open.reduce((sum, item) => sum + item.subtotal, 0))}.`
    );
  }
  if (agent === 'nina') parts.push(numbersBlock('Últimos 30 dias', last30), await loyaltyBlock(business, data, at));
  if (agent === 'bruno') {
    const previous = periodNumbers(data.orders, at - 60 * DAY, at - 30 * DAY);
    parts.push(numbersBlock('Últimos 30 dias', last30), numbersBlock('30 dias anteriores', previous));
    const [ingredients, recipes] = await Promise.all([
      readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', business.id),
      readCollectionBy<Recipe>(RECIPES, 'businessId', business.id)
    ]);
    if (recipes.length) {
      const report = cmvReport(
        data.orders,
        recipes,
        ingredients,
        saoPauloDay(new Date(at - 30 * DAY)),
        saoPauloDay(now)
      );
      parts.push(
        `CMV (fichas técnicas, últimos 30 dias): ${brl(report.cmv)} sobre ${brl(report.revenue)} — margem bruta ${brl(report.grossMargin)} (${report.grossMarginPercent}%). Cobertura das fichas: ${report.coveragePercent}% do faturamento.`,
        ...report.products
          .slice(0, 10)
          .map((item) => `  - ${item.name}: ${item.quantity} vendidos, ${brl(item.revenue)}, CMV ${brl(item.cmv)}`)
      );
    } else parts.push('CMV: a loja ainda não cadastrou fichas técnicas (custo dos produtos).');
  }
  return parts.join('\n\n');
}

export const agentSystem = (agent: AgentId) => `${COMMON}\n\n${ROLES[agent] ?? ''}`.trim();

/**
 * Conversa vinda do painel → turnos da IA: até as 12 últimas mensagens, cada uma até 2.000 caracteres,
 * começando pelo cliente (a saudação do agente na tela não vai) e terminando numa pergunta.
 */
export function chatTurns(raw: unknown): ChatTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns = raw
    .slice(-12)
    .map((item) => {
      const value = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const content = typeof value.text === 'string' ? value.text.trim().slice(0, 2000) : '';
      return { role: value.role === 'user' ? ('user' as const) : ('assistant' as const), content };
    })
    .filter((turn) => turn.content);
  while (turns.length && turns[0].role !== 'user') turns.shift();
  return turns.length && turns[turns.length - 1].role === 'user' ? turns : null;
}
