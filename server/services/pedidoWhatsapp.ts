import { customerOrderNumber } from '../../src/utils/avisos';
import { randomUUID } from 'node:crypto';
import type { Business, StorefrontOrder, StorefrontSettings, WhatsAppMessage } from '../../src/types';
import { phoneKey } from '../../src/utils/crm';
import { itemLabel, resolveSelection } from '../../src/utils/productOptions';
import { mutateCollection, readCollectionBy } from '../database/repository';
import {
  createStorefrontOrder,
  liveCatalog,
  publicSlug,
  quoteStorefrontOrder,
  resolvePublicStore,
  type NewOrderInput
} from '../routes/storefront';
import { sendBotButtons, sendBotText } from './atendenteEnvio';
import { reportServerError } from './errorReports';
import { onOrderPaid } from './orderHooks';
import { cleanPayerDocument, ensurePixCharge, PIX_TTL_MS, type OnlineCharge } from './payments/charges';

/**
 * Pedido pelo WhatsApp. A IA só preenche um rascunho e pede o resumo; os valores saem do cardápio e o texto do resumo
 * é escrito aqui. O pedido nasce do toque do cliente no botão "Confirmar pedido", sem a IA no caminho: nenhuma
 * mensagem consegue convencer a IA a registrar um pedido, e o resumo confirmado é exatamente o que vira pedido.
 */

const COLLECTION = 'order-drafts';
const DRAFT_DAYS = 1;

export type OrderDraft = {
  id: string;
  businessId: string;
  contact: string;
  /** Sobe a cada alteração: um botão de um resumo antigo deixa de valer. */
  revision: number;
  status: 'open' | 'ordered';
  customerName?: string;
  items?: { productId: string; quantity: number; options?: unknown; note?: string }[];
  fulfillment?: 'delivery' | 'pickup';
  address?: Record<string, string>;
  /** Localização enviada pelo cliente: usada no cálculo da taxa de entrega. */
  location?: { latitude: number; longitude: number };
  payment?: 'pix' | 'cash' | 'card';
  changeFor?: number;
  /** CPF para o Pix no Asaas. Apagado quando o pedido é registrado. */
  payerDocument?: string;
  note?: string;
  /** Total mostrado no último resumo: se o valor mudar até o cliente confirmar, ele vê o novo antes. */
  summaryTotal?: number;
  updatedAt: string;
};

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const openDraft = async (businessId: string, contact: string) =>
  (await readCollectionBy<OrderDraft>(COLLECTION, 'businessId', businessId)).find(
    (draft) => draft.contact === contact && draft.status === 'open'
  );

const saveDraft = (draft: OrderDraft) =>
  mutateCollection<OrderDraft, OrderDraft>(COLLECTION, (drafts) => {
    const saved = { ...draft, updatedAt: new Date().toISOString() };
    return { items: [...drafts.filter((item) => item.id !== draft.id), saved], result: saved };
  });

const newDraft = (businessId: string, contact: string): OrderDraft => ({
  id: randomUUID(),
  businessId,
  contact,
  revision: 0,
  status: 'open',
  updatedAt: new Date().toISOString()
});

async function storeOf(business: Business) {
  const [settings] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id);
  return resolvePublicStore(settings?.slug || publicSlug(business));
}

const orderInput = (draft: OrderDraft): NewOrderInput => ({
  customerName: draft.customerName,
  // O telefone é o de quem está na conversa, nunca um número escrito na mensagem.
  customerPhone: draft.contact,
  fulfillment: draft.fulfillment,
  items: draft.items,
  address: draft.address,
  payment: draft.payment,
  changeFor: draft.changeFor,
  payerDocument: draft.payerDocument,
  note: draft.note
});

const pointOf = (draft: OrderDraft): [number, number] | undefined =>
  draft.location ? [draft.location.latitude, draft.location.longitude] : undefined;

function missingFields(draft: OrderDraft) {
  const missing: string[] = [];
  if (!draft.items?.length) missing.push('itens');
  if (!draft.fulfillment) missing.push('entrega ou retirada');
  if (draft.fulfillment === 'delivery' && !draft.address) missing.push('endereço');
  if (!draft.customerName) missing.push('nome do cliente');
  if (!draft.payment) missing.push('forma de pagamento');
  return missing;
}

/** Como a IA enxerga o rascunho a cada mensagem. O CPF nunca volta para ela. */
export async function draftState(businessId: string, contact: string) {
  const draft = await openDraft(businessId, contact);
  if (!draft) return 'Pedido em andamento: nenhum.';
  return `Pedido em andamento: ${JSON.stringify({
    nome: draft.customerName,
    itens: draft.items,
    forma: draft.fulfillment,
    endereco: draft.address,
    localizacaoRecebida: Boolean(draft.location),
    pagamento: draft.payment,
    trocoPara: draft.changeFor,
    cpfInformado: Boolean(draft.payerDocument),
    observacao: draft.note,
    falta: missingFields(draft)
  })}`;
}

/** O cliente mandou a localização: fica no rascunho para calcular a taxa de entrega. */
export async function rememberLocation(businessId: string, contact: string, messages: WhatsAppMessage[]) {
  const location = messages.filter((message) => message.location).at(-1)?.location;
  if (!location) return;
  const draft = (await openDraft(businessId, contact)) ?? newDraft(businessId, contact);
  await saveDraft({ ...draft, location, revision: draft.revision + 1 });
}

/* ---------- ferramentas da IA ---------- */

export const ORDER_TOOLS = [
  {
    name: 'atualizar_pedido',
    description:
      'Grava no rascunho o que o cliente informou. Envie só os campos que mudaram. "items" substitui a lista inteira de itens, então mande todos os itens a cada alteração. Use os ids que aparecem entre parênteses no cardápio. Devolve os preços e o que ainda falta.',
    input_schema: {
      type: 'object' as const,
      properties: {
        customerName: { type: 'string', description: 'Nome do cliente.' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              productId: { type: 'string' },
              quantity: { type: 'integer', minimum: 1 },
              options: {
                type: 'array',
                description: 'Opções escolhidas, por grupo.',
                items: {
                  type: 'object',
                  properties: {
                    groupId: { type: 'string' },
                    optionIds: { type: 'array', items: { type: 'string' } }
                  },
                  required: ['groupId', 'optionIds']
                }
              },
              note: { type: 'string', description: 'Observação do item, ex.: sem cebola.' }
            },
            required: ['productId', 'quantity']
          }
        },
        fulfillment: { type: 'string', enum: ['delivery', 'pickup'] },
        address: {
          type: 'object',
          properties: {
            cep: { type: 'string' },
            street: { type: 'string' },
            number: { type: 'string' },
            complement: { type: 'string' },
            neighborhood: { type: 'string' },
            city: { type: 'string' },
            state: { type: 'string', description: 'UF com duas letras.' }
          },
          required: ['cep', 'street', 'number', 'neighborhood', 'city', 'state']
        },
        payment: {
          type: 'string',
          enum: ['pix', 'cash', 'card'],
          description: 'card = cartão na entrega ou retirada.'
        },
        changeFor: { type: 'number', description: 'Pagamento em dinheiro: troco para quanto.' },
        payerDocument: { type: 'string', description: 'CPF ou CNPJ, só quando uma ferramenta pedir.' },
        note: { type: 'string', description: 'Observação geral do pedido.' }
      }
    }
  },
  {
    name: 'enviar_resumo',
    description:
      'Calcula o pedido e envia ao cliente o resumo com os botões de confirmar e alterar. Chame quando não faltar nada. Quem escreve o resumo é o sistema: depois de chamar com sucesso, responda com reply vazio.',
    input_schema: { type: 'object' as const, properties: {} }
  },
  {
    name: 'consultar_pedidos',
    description: 'Lista os últimos pedidos deste cliente nesta loja, com situação e pagamento.',
    input_schema: { type: 'object' as const, properties: {} }
  }
];

export type ToolResult = { content: string; isError?: boolean };

function draftChanges(input: Record<string, unknown>): Partial<OrderDraft> | { error: string } {
  const changes: Partial<OrderDraft> = {};
  if (input.customerName !== undefined) changes.customerName = text(input.customerName, 80) || undefined;
  if (input.items !== undefined) {
    if (!Array.isArray(input.items)) return { error: 'items precisa ser uma lista.' };
    changes.items = input.items.slice(0, 60).map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      return {
        productId: text(item.productId, 100),
        quantity: Math.floor(Number(item.quantity)),
        options: item.options,
        note: text(item.note, 140) || undefined
      };
    });
  }
  if (input.fulfillment === 'delivery' || input.fulfillment === 'pickup') changes.fulfillment = input.fulfillment;
  if (input.address && typeof input.address === 'object') {
    const raw = input.address as Record<string, unknown>;
    changes.address = Object.fromEntries(
      ['cep', 'street', 'number', 'complement', 'neighborhood', 'city', 'state'].map((key) => [
        key,
        text(raw[key], 160)
      ])
    );
  }
  if (input.payment === 'pix' || input.payment === 'cash' || input.payment === 'card') changes.payment = input.payment;
  if (typeof input.changeFor === 'number' && Number.isFinite(input.changeFor)) changes.changeFor = input.changeFor;
  if (input.payerDocument !== undefined) {
    const document = cleanPayerDocument(input.payerDocument);
    if (!document) return { error: 'CPF ou CNPJ inválido. Peça para o cliente conferir.' };
    changes.payerDocument = document;
  }
  if (input.note !== undefined) changes.note = text(input.note, 500) || undefined;
  return changes;
}

/** Preço de cada item, para a IA responder com o valor certo antes de o pedido estar completo. */
async function itemPrices(draft: OrderDraft) {
  const catalog = await liveCatalog(draft.businessId);
  return (draft.items ?? []).map((item) => {
    const product = catalog.find((entry) => entry.id === item.productId);
    if (!product) return { erro: `Produto ${item.productId} não existe no cardápio.` };
    const chosen = resolveSelection(product, item.options);
    if ('error' in chosen) return { produto: product.name, erro: chosen.error };
    return { produto: product.name, quantidade: item.quantity, precoUnitario: chosen.unitPrice };
  });
}

function summaryText(
  draft: OrderDraft,
  quote: { items: Parameters<typeof itemLabel>[0][]; subtotal: number; deliveryFee: number; total: number }
) {
  const lines = ['Confira o seu pedido:', ''];
  quote.items.forEach((item, index) => {
    const quantity = draft.items?.[index]?.quantity ?? 1;
    const note = draft.items?.[index]?.note;
    lines.push(`${quantity}x ${itemLabel(item)}${note ? ` (${note})` : ''}`);
  });
  lines.push('', `Subtotal: ${money(quote.subtotal)}`);
  if (draft.fulfillment === 'delivery') {
    const address = draft.address ?? {};
    lines.push(`Entrega: ${money(quote.deliveryFee)}`);
    lines.push(`Total: ${money(quote.total)}`, '');
    lines.push(
      `Entregar em: ${address.street}, ${address.number}${address.complement ? ` (${address.complement})` : ''} - ${address.neighborhood}, ${address.city}/${address.state}`
    );
  } else lines.push(`Total: ${money(quote.total)}`, '', 'Retirada no local');
  const payment =
    draft.payment === 'cash'
      ? `Dinheiro${draft.changeFor ? ` (troco para ${money(draft.changeFor)})` : ''}`
      : draft.payment === 'card'
        ? 'Cartão na entrega ou retirada'
        : 'Pix';
  lines.push(`Pagamento: ${payment}`, `Nome: ${draft.customerName}`);
  if (draft.note) lines.push(`Observação: ${draft.note}`);
  lines.push('', 'Está tudo certo?');
  return lines.join('\n');
}

const STATUS_LABELS: Record<StorefrontOrder['status'], string> = {
  waiting: 'recebido, aguardando a loja',
  preparing: 'em preparo',
  delivery: 'saiu para entrega ou está pronto para retirada',
  finished: 'concluído',
  cancelled: 'cancelado'
};

const toolError = (content: string): ToolResult => ({ content, isError: true });

/** Executa uma ferramenta pedida pela IA. Tudo o que chega aqui é conferido: a IA pode ter sido induzida pelo cliente. */
export async function runOrderTool(
  business: Business,
  contact: string,
  name: string,
  input: Record<string, unknown>,
  onSummarySent: () => void
): Promise<ToolResult> {
  if (name === 'consultar_pedidos') {
    const key = phoneKey(contact);
    const orders = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id))
      .filter((order) => phoneKey(order.customerPhone) === key)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 3);
    return {
      content: orders.length
        ? JSON.stringify(
            orders.map((order) => ({
              numero: order.orderNumber,
              situacao: order.awaitingPayment ? 'aguardando o pagamento do Pix' : STATUS_LABELS[order.status],
              total: order.total,
              pago: Boolean(order.paidAt),
              feitoEm: order.createdAt
            }))
          )
        : 'Nenhum pedido encontrado para este cliente.'
    };
  }
  const current = (await openDraft(business.id, contact)) ?? newDraft(business.id, contact);
  if (name === 'atualizar_pedido') {
    const changes = draftChanges(input);
    if ('error' in changes) return toolError(changes.error as string);
    const draft = await saveDraft({ ...current, ...changes, revision: current.revision + 1 });
    const missing = missingFields(draft!);
    return { content: JSON.stringify({ itens: await itemPrices(draft!), falta: missing }) };
  }
  if (name === 'enviar_resumo') {
    const missing = missingFields(current);
    if (missing.length) return toolError(`Ainda falta: ${missing.join(', ')}.`);
    const store = await storeOf(business);
    if (!store) return toolError('Loja não encontrada.');
    const quote = await quoteStorefrontOrder(store, orderInput(current), pointOf(current));
    // O motivo vem das mesmas regras do cardápio (fechado, fora da área, pedido mínimo, CPF...).
    if ('error' in quote) return toolError(quote.error);
    await saveDraft({ ...current, summaryTotal: quote.total });
    await sendBotButtons(
      business,
      contact,
      summaryText(current, quote),
      [
        { id: `confirmar:${current.id}:${current.revision}`, title: 'Confirmar pedido' },
        { id: `alterar:${current.id}`, title: 'Alterar' }
      ],
      'Está tudo certo no resumo acima?'
    );
    onSummarySent();
    return { content: 'Resumo enviado. Responda com reply vazio.' };
  }
  return toolError(`Ferramenta desconhecida: ${name}.`);
}

/* ---------- depois do botão ---------- */

const trackingLink = (origin: string, order: StorefrontOrder) => `${origin}/pedido/status/${order.publicToken}`;

/** Envia o Pix copia e cola em uma mensagem só com o código, fácil de copiar no celular. */
async function sendPixCode(business: Business, contact: string, order: StorefrontOrder, origin: string, renew = false) {
  const outcome = await ensurePixCharge(order, { renew, storeName: business.name });
  if ('error' in outcome || !outcome.charge.code) {
    await sendBotText(
      business,
      contact,
      `Não consegui gerar o Pix agora. Você pode gerar por este link: ${trackingLink(origin, order)}`
    );
    return;
  }
  const minutes = Math.round(PIX_TTL_MS / 60_000);
  await sendBotText(
    business,
    contact,
    `Pix de ${money(order.total)} para o pedido #${customerOrderNumber(order)}. Copie o código da próxima mensagem e cole no app do banco. Ele vale por ${minutes} minutos; o pedido vai para o preparo quando o pagamento for confirmado.`
  );
  await sendBotText(business, contact, outcome.charge.code);
}

async function confirmOrder(business: Business, contact: string, draftId: string, revision: number, origin: string) {
  const [draft] = (await readCollectionBy<OrderDraft>(COLLECTION, 'businessId', business.id)).filter(
    (item) => item.id === draftId && item.contact === contact
  );
  // Botão de um resumo anterior nunca vira pedido, nem depois de o pedido mais novo ter sido registrado.
  if (!draft || draft.revision !== revision) {
    await sendBotText(
      business,
      contact,
      'Esse resumo não vale mais porque o pedido mudou. Confira o resumo mais recente.'
    );
    return;
  }
  const store = await storeOf(business);
  if (!store) throw new Error('Loja não encontrada para confirmar o pedido.');
  const externalId = `whatsapp-draft:${draft.id}:${revision}`;
  const already = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).some(
    (order) => order.externalId === externalId
  );
  // O cliente confirmou um valor: se o preço ou a taxa mudaram desde o resumo, ele vê o valor novo antes de decidir.
  if (!already) {
    const quote = await quoteStorefrontOrder(store, orderInput(draft), pointOf(draft));
    if ('error' in quote) {
      if (quote.status === 503) throw new Error(quote.error);
      await sendBotText(business, contact, `Não consegui registrar o pedido: ${quote.error}`);
      return;
    }
    if (quote.total !== draft.summaryTotal) {
      await saveDraft({ ...draft, summaryTotal: quote.total });
      await sendBotButtons(
        business,
        contact,
        `O valor do pedido mudou desde o resumo: o total agora é ${money(quote.total)}. Quer confirmar com o novo valor?`,
        [
          { id: `confirmar:${draft.id}:${revision}`, title: 'Confirmar pedido' },
          { id: `alterar:${draft.id}`, title: 'Alterar' }
        ],
        'Quer confirmar com o novo valor?'
      );
      return;
    }
  }
  // Tocar duas vezes, ou repetir depois de uma queda, devolve o mesmo pedido.
  const result = await createStorefrontOrder(store, orderInput(draft), {
    source: 'whatsapp',
    externalId,
    point: pointOf(draft)
  });
  if ('error' in result) {
    if (result.status === 503) throw new Error(result.error);
    await sendBotText(business, contact, `Não consegui registrar o pedido: ${result.error}`);
    return;
  }
  const { order } = result;
  await saveDraft({ ...draft, status: 'ordered', payerDocument: undefined });
  await sendBotText(
    business,
    contact,
    `Pedido #${customerOrderNumber(order)} registrado! Total: ${money(order.total)}.\nAcompanhe aqui: ${trackingLink(origin, order)}`
  );
  if (order.payment === 'pix' && !order.paidAt) {
    if (order.awaitingPayment) await sendPixCode(business, contact, order, origin);
    // Pix com a chave da loja: o código está no link, e quem confirma o pagamento é a equipe.
    else await sendBotText(business, contact, 'O código do Pix está no link acima.');
  }
}

async function renewPix(business: Business, contact: string, orderId: string, origin: string) {
  const [order] = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).filter(
    (item) => item.id === orderId && phoneKey(item.customerPhone) === phoneKey(contact)
  );
  if (!order) return sendBotText(business, contact, 'Não encontrei esse pedido.');
  if (order.paidAt) return sendBotText(business, contact, `O pedido #${customerOrderNumber(order)} já está pago.`);
  if (order.status === 'cancelled')
    return sendBotText(
      business,
      contact,
      `O pedido #${customerOrderNumber(order)} foi cancelado. Se quiser, é só pedir de novo.`
    );
  return sendPixCode(business, contact, order, origin, true);
}

/**
 * Trata o toque em um botão, sem passar pela IA. Devolve false quando o botão não é daqui
 * (ex.: "Alterar", que segue para a IA continuar a conversa).
 */
export async function handleOrderButton(business: Business, contact: string, replyId: string, origin: string) {
  const [kind, id, revision] = replyId.split(':');
  if (kind === 'confirmar' && id && revision) {
    await confirmOrder(business, contact, id, Number(revision), origin);
    return true;
  }
  if (kind === 'novo-pix' && id) {
    await renewPix(business, contact, id, origin);
    return true;
  }
  return false;
}

/** Pix venceu em um pedido feito pelo WhatsApp: oferece outro. Falha aqui não interrompe a verificação dos outros. */
export async function offerNewPix(business: Business, charge: OnlineCharge) {
  const [order] = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).filter(
    (item) => item.id === charge.orderId
  );
  if (!order || order.source !== 'whatsapp' || !order.awaitingPayment || order.paidAt || order.status !== 'waiting')
    return;
  await sendBotButtons(
    business,
    order.customerPhone,
    `O Pix do pedido #${customerOrderNumber(order)} expirou. Se ainda quiser o pedido, é só gerar um novo com o mesmo valor (${money(order.total)}).`,
    [{ id: `novo-pix:${order.id}`, title: 'Gerar novo Pix' }],
    'Quer gerar um novo Pix?'
  );
}

/** Rascunhos abandonados ou já convertidos saem do banco (podem ter endereço e CPF). */
export async function purgeOldDrafts(now = Date.now()) {
  await mutateCollection<OrderDraft, true>(COLLECTION, (drafts) => {
    const kept = drafts.filter((draft) => now - Date.parse(draft.updatedAt) < DRAFT_DAYS * 86_400_000);
    return kept.length === drafts.length ? null : { items: kept, result: true };
  });
}

// Pagamento confirmado em pedido do WhatsApp: o cliente fica sabendo na hora, na mesma conversa.
onOrderPaid(async (order) => {
  if (order.source !== 'whatsapp') return;
  const [business] = await readCollectionBy<Business>('businesses', 'id', order.businessId);
  if (!business) return;
  await sendBotText(
    business,
    order.customerPhone,
    `Pagamento confirmado! O pedido #${customerOrderNumber(order)} já está com a loja.`
  ).catch((error) => reportServerError(error, `aviso de pagamento do pedido ${order.orderNumber}`));
});
