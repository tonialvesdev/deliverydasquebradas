import type { StaffOrderPayload } from '../../services/api/client';
import { itemLabel } from '../../utils/productOptions';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import type { StorefrontOrder, WhatsAppMessage } from '../../types';
import { findBrlAmount } from '../../utils/money';
import { phoneKey } from '../../utils/crm';
import type { DraftExtraItem, OrderStage, PdvDraft, PdvFulfillment, PdvOrder, PrepTimes } from './types';

/** Regras do PDV que não dependem de tela: formatação, conversão de pedidos e rascunhos. */

/** Colunas do gestor de pedidos, na ordem. Retirada e mesa pulam "Em rota": de pronto vão a finalizado. */
export const STAGES: { id: OrderStage; label: string; shortLabel: string; action?: string; empty: string }[] = [
  {
    id: 'waiting',
    label: 'Novos pedidos',
    shortLabel: 'Novos',
    action: 'Aceitar pedido',
    empty: 'Os pedidos feitos na sua loja chegam aqui.'
  },
  {
    id: 'preparing',
    label: 'Em preparo',
    shortLabel: 'Em preparo',
    action: 'Pedido pronto',
    empty: 'Nenhum pedido sendo preparado.'
  },
  {
    id: 'ready',
    label: 'Prontos',
    shortLabel: 'Prontos',
    action: 'Saiu para entrega',
    empty: 'Aqui ficam os pedidos prontos para sair ou para o cliente retirar.'
  },
  {
    id: 'delivery',
    label: 'Em rota',
    shortLabel: 'Em rota',
    action: 'Pedido entregue',
    empty: 'Aqui ficam os pedidos a caminho do cliente.'
  },
  { id: 'finished', label: 'Finalizados', shortLabel: 'Finalizados', empty: 'Nenhum pedido finalizado ainda.' }
];

export const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const comparable = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

/** Próxima etapa do pedido. Sem o tipo (ou na entrega), segue todas as colunas; retirada e mesa pulam "Em rota". */
export function nextStageOf(stage: OrderStage, fulfillment?: PdvFulfillment): OrderStage | undefined {
  if (stage === 'ready' && fulfillment && fulfillment !== 'delivery') return 'finished';
  return STAGES[STAGES.findIndex((item) => item.id === stage) + 1]?.id;
}

/** Texto do botão que leva o pedido à próxima etapa (vazio quando não há próxima). */
export function stageActionLabel(order: PdvOrder) {
  if (order.cancelled) return '';
  if (order.stage === 'ready')
    return orderFulfillment(order) === 'delivery'
      ? 'Saiu para entrega'
      : orderFulfillment(order) === 'table'
        ? 'Servido na mesa'
        : 'Cliente retirou';
  return STAGES.find((item) => item.id === order.stage)?.action ?? '';
}

export function orderFulfillment(order: PdvOrder): PdvFulfillment {
  if (order.fulfillment) return order.fulfillment;
  if (order.tableNumber) return 'table';
  return /retirada|balc[aã]o/i.test(order.address) ? 'pickup' : 'delivery';
}

export function preparationMinutes(order: PdvOrder, prepTimes: PrepTimes) {
  return orderFulfillment(order) === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax;
}

/** Contagem regressiva "mm:ss"; passado o prazo, conta o atraso. */
export function countdownText(deadline: number, now: number) {
  const totalSeconds = Math.max(0, Math.ceil(Math.abs(deadline - now) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  // Passou de uma hora: "2h 15min" ou "1 dia" (antes saía "2069:09", que ninguém lê).
  if (minutes >= 24 * 60) {
    const days = Math.floor(minutes / (24 * 60));
    return days === 1 ? '1 dia' : `${days} dias`;
  }
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}min`;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Busca do quadro: nome do cliente, número do pedido ("#2004", "pedido 2004") ou telefone. */
export function matchesOrderSearch(order: PdvOrder, query: string) {
  const raw = query.trim();
  if (!raw) return true;
  const normalized = comparable(raw);
  const orderNumber = normalized
    .replace(/^pedido\s*/, '')
    .replace(/^#/, '')
    .trim();
  const phoneDigits = raw.replace(/\D/g, '');
  return (
    comparable(order.customer).includes(normalized) ||
    (orderNumber.length > 0 && String(order.id).includes(orderNumber)) ||
    (phoneDigits.length > 0 && order.phone.replace(/\D/g, '').includes(phoneDigits)) ||
    // Código que o iFood mostra ao cliente e ao entregador.
    (orderNumber.length > 0 &&
      Boolean(order.ifood && comparable(order.ifood.displayId).includes(orderNumber.replace(/^ifood\s*/, ''))))
  );
}

/** Mesas ocupadas: a primeira comanda aberta de cada mesa. */
export function occupiedTables(orders: PdvOrder[]) {
  const occupied = new Map<number, PdvOrder>();
  orders
    .filter((order) => order.tableNumber && order.stage !== 'finished')
    .forEach((order) => {
      if (!occupied.has(order.tableNumber!)) occupied.set(order.tableNumber!, order);
    });
  return occupied;
}

/** O pedido na próxima etapa, já no topo da lista; ao entrar em preparo, começa o prazo. */
export function moveOrderToStage(
  orders: PdvOrder[],
  id: number,
  nextStage: OrderStage,
  prepTimes: PrepTimes,
  now = Date.now()
): PdvOrder[] {
  const moving = orders.find((order) => order.id === id);
  if (!moving) return orders;
  const moved: PdvOrder =
    nextStage === 'preparing'
      ? {
          ...moving,
          stage: nextStage,
          fulfillment: orderFulfillment(moving),
          preparingStartedAt: now,
          prepDeadlineAt: now + preparationMinutes(moving, prepTimes) * 60_000
        }
      : { ...moving, stage: nextStage };
  return [moved, ...orders.filter((order) => order.id !== id)];
}

/* ---------- pedido do servidor -> cartão do quadro ---------- */

const SOURCE_LABELS = { site: 'Site', pdv: 'PDV', whatsapp: 'WhatsApp', ifood: 'iFood' } as const;

/** Telefone do iFood (0800) com o localizador que o cliente informa ao atender. */
const ifoodPhone = (order: StorefrontOrder) =>
  order.ifood?.phone
    ? `${order.ifood.phone}${order.ifood.phoneLocalizer ? ` · localizador ${order.ifood.phoneLocalizer}` : ''}`
    : '';

/** Pedido do iFood com algo para a equipe ver: aviso, falha de sincronização ou cliente pedindo cancelamento. */
export const ifoodAttention = (order: PdvOrder) =>
  Boolean(order.ifood && (order.ifood.syncError || order.ifood.dispute));

export function storefrontOrder(order: StorefrontOrder, prepTimes: PrepTimes, customerOrders = 1): PdvOrder {
  const address =
    order.fulfillment === 'table'
      ? `Mesa ${order.tableNumber}`
      : order.fulfillment === 'pickup'
        ? 'Retirada no balcão'
        : order.address
          ? `${order.address.street}, ${order.address.number} · ${order.address.neighborhood} · ${order.address.city}/${order.address.state}`
          : order.addressText || 'Endereço não informado';
  const payment =
    order.paymentLabel ??
    (order.payment === 'pix'
      ? 'Pix'
      : order.payment === 'card'
        ? 'Cartão na entrega'
        : order.changeFor
          ? `Dinheiro · troco para ${money(order.changeFor)}`
          : 'Dinheiro');
  const acceptedAt =
    order.status === 'preparing'
      ? new Date(order.acceptedAt || order.updatedAt || order.createdAt).getTime()
      : undefined;
  const prepDuration = order.fulfillment === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax;
  return {
    id: order.orderNumber,
    storefrontOrderId: order.id,
    offline: order.id.startsWith('offline:') || undefined,
    customer: order.customerName,
    // O servidor grava em cada pedido quantos o cliente já fez na loja; o número da tela é a reserva.
    customerOrders: order.customerOrderCount ?? customerOrders,
    ...(order.customerSince ? { customerSince: order.customerSince } : {}),
    phone: order.customerPhone || ifoodPhone(order) || 'Telefone não informado',
    address,
    complement: order.address?.complement || undefined,
    items: order.items.map((item) => `${item.quantity}x ${itemLabel(item)}`),
    lineItems: order.items,
    total: order.totalPending ? 'A confirmar' : money(order.total),
    totalPending: order.totalPending,
    payment,
    time: new Date(order.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    stage: order.status === 'cancelled' ? 'finished' : order.status,
    source: SOURCE_LABELS[order.source ?? 'site'],
    createdAt: order.createdAt,
    printedAt: order.printedAt,
    boardClearedAt: order.boardClearedAt,
    ticketNumber: order.ticketNumber,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    fulfillment: order.fulfillment,
    tableNumber: order.tableNumber,
    note: order.note,
    deliveryAddress: order.address,
    discount: order.discount,
    couponCode: order.couponCode,
    cashbackUsed: order.cashbackUsed,
    cancelled: order.status === 'cancelled' || undefined,
    cancelReason: order.cancelReason,
    cancelMessage: order.cancelMessage,
    cancelNotifiedAt: order.cancelNotifiedAt,
    scheduledFor: order.scheduledFor,
    pixStatus:
      order.payment !== 'pix' || !order.pixOnline
        ? undefined
        : order.paidAt
          ? 'paid'
          : order.pixClaimedAt
            ? 'claimed'
            : 'pending',
    courierId: order.courierId,
    courierName: order.courierName,
    paymentMethod: order.payment,
    changeFor: order.changeFor,
    paidAt: order.paidAt,
    onlinePayment: order.onlinePayment,
    ifood: order.ifood,
    statusHistory: order.statusHistory,
    acceptedAt: order.acceptedAt,
    deliveredAt: order.deliveredAt,
    cancelledAt: order.cancelledAt,
    preparingStartedAt: acceptedAt,
    prepDeadlineAt: acceptedAt ? acceptedAt + prepDuration * 60_000 : undefined
  };
}

/** Quantos pedidos cada telefone já fez, para o selo de cliente recorrente. */
export function ordersByPhone(orders: StorefrontOrder[]) {
  const counts = new Map<string, number>();
  orders.forEach((order) => {
    if (order.status === 'cancelled') return;
    const digits = phoneKey(order.customerPhone);
    if (digits.length >= 10) counts.set(digits, (counts.get(digits) ?? 0) + 1);
  });
  return (order: StorefrontOrder) => counts.get(phoneKey(order.customerPhone)) ?? 1;
}

/* ---------- WhatsApp ---------- */

/**
 * Mensagem do WhatsApp que é um pedido novo (vira pedido no PDV). Acompanhar, cobrar ou reclamar de um pedido
 * ("quero acompanhar meu pedido", "cadê meu pedido?") nunca vira pedido: a palavra "pedido" sozinha não basta.
 */
export function looksLikeWhatsAppOrder(text: string) {
  const normalized = text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
  const aboutExisting =
    /\b(acompanhar|acompanhamento|cade|meu pedido|status|ja saiu|saiu|demora|demorando|previsao|cancelar|cancela|reclama|chegou|errado|faltou)\b/.test(
      normalized
    );
  if (aboutExisting) return false;
  // Pedido escrito no formato "Pedido: 2 pizzas…" ou "quero fazer um pedido".
  const writtenOrder =
    /(^|\n)\s*pedido\s*:/.test(normalized) || /\b(fazer um pedido|fechar o pedido|anota ai)\b/.test(normalized);
  const buyingIntent = /\b(quero|vou querer|gostaria de|manda|me ve|pode mandar)\b/.test(normalized);
  const menuItem =
    /\b(pizzas?|combos?|calabresa|marguerita|portuguesa|frango|refrigerantes?|refri|sucos?|bebidas?|lanches?|hamburguer|x-?\w+|porcao|acai|esfihas?|pastel|coca)\b/.test(
      normalized
    );
  const quantityItem =
    /\b\d+\s*x?\s+(pizzas?|combos?|lanches?|refri|refrigerantes?|cocas?|sucos?|esfihas?|x-?\w+)\b/.test(normalized);
  return writtenOrder || quantityItem || (buyingIntent && menuItem);
}

/**
 * Monta o pedido a registrar a partir de uma mensagem do WhatsApp. O valor
 * informado na mensagem vai no primeiro item; sem valor, o pedido fica com
 * total "a confirmar" até o atendente editar.
 */
export function whatsappOrderPayload(message: WhatsAppMessage, status: 'waiting' | 'preparing'): StaffOrderPayload {
  const lines = message.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const total = findBrlAmount(message.text);
  const paymentLabel = /\bpix\b/i.test(message.text)
    ? 'Pix'
    : /\bdinheiro\b/i.test(message.text)
      ? 'Dinheiro'
      : /cart[aã]o/i.test(message.text)
        ? 'Cartão'
        : 'Pagamento a confirmar';
  const pickup = /retirada|retirar|balc[aã]o/i.test(message.text);
  const addressLine = lines.find((line) => /endere[cç]o|entrega|rua|avenida|\bav\./i.test(line));
  const itemLines = lines.filter((line) => !/^(pedido|total|pagamento|endere[cç]o|entrega|retirada)\s*:/i.test(line));
  const names = (itemLines.length ? itemLines.slice(0, 4) : [message.text]).map((line) => line.slice(0, 120));
  return {
    source: 'whatsapp',
    externalId: message.id,
    status,
    customerName: message.contactName || `Cliente WhatsApp ${message.from.slice(-4)}`,
    customerPhone: message.from,
    fulfillment: pickup ? 'pickup' : 'delivery',
    addressText: pickup ? undefined : addressLine || 'Confirmar endereço pelo WhatsApp',
    items: names.map((name, index) => ({ name, quantity: 1, unitPrice: index === 0 ? total : 0 })),
    deliveryFee: 0,
    paymentLabel,
    totalPending: total === 0
  };
}

/* ---------- pedidos antigos que só existiam no navegador ---------- */

/** Pedidos de exemplo que versões antigas criavam sozinhas; não são migrados para o servidor. */
const LEGACY_SAMPLE_ORDERS = new Set([
  '1048:Mariana Costa',
  '1047:Felipe Souza',
  '1046:Ana Beatriz',
  '1045:Carlos Lima',
  '1044:Juliana Alves',
  '1043:Rafael Nunes'
]);

/** Os pedidos antigos que ainda valem a pena enviar: em andamento, de verdade (não de exemplo) e ainda sem cópia no servidor. */
export function pendingLegacyOrders(legacy: PdvOrder[]) {
  return legacy.filter(
    (order) =>
      !order.storefrontOrderId &&
      order.stage !== 'finished' &&
      !LEGACY_SAMPLE_ORDERS.has(`${order.id}:${order.customer}`)
  );
}

/** Converte um pedido que só existia no navegador para o formato do servidor. */
export function legacyOrderPayload(order: PdvOrder): StaffOrderPayload {
  const fulfillment = orderFulfillment(order);
  const subtotal = order.subtotal ?? 0;
  // O formato antigo trazia a quantidade no texto ("2 Pizza calabresa").
  const lines = order.items
    .filter((item) => !/^obs\.:/i.test(item))
    .map((item) => {
      const match = item.match(/^\s*(\d{1,2})\s*x?\s+(.+)$/i);
      return match
        ? { name: match[2].slice(0, 120), quantity: Number(match[1]) }
        : { name: item.slice(0, 120), quantity: 1 };
    });
  const legacyNote = order.items.find((item) => /^obs\.:/i.test(item))?.replace(/^obs\.:\s*/i, '');
  return {
    source: order.source === 'WhatsApp' ? 'whatsapp' : 'pdv',
    status: order.stage === 'waiting' ? 'waiting' : 'preparing',
    customerName: order.customer,
    customerPhone: order.phone === 'Telefone não informado' ? '' : order.phone,
    fulfillment,
    tableNumber: order.tableNumber,
    address: order.deliveryAddress,
    addressText: fulfillment === 'delivery' && !order.deliveryAddress ? order.address : undefined,
    // Sem preço por item no formato antigo, o subtotal vai no primeiro item (dividido pela quantidade quando dá certo em centavos).
    items: (lines.length ? lines : [{ name: 'Pedido', quantity: 1 }]).map((line, index) => {
      if (index > 0) return { ...line, unitPrice: 0 };
      const divisible = Math.round(subtotal * 100) % line.quantity === 0;
      return divisible
        ? { ...line, unitPrice: subtotal / line.quantity }
        : { name: `${line.quantity}x ${line.name}`, quantity: 1, unitPrice: subtotal };
    }),
    deliveryFee: order.deliveryFee ?? 0,
    paymentLabel: order.payment,
    note: order.note || legacyNote,
    totalPending: subtotal === 0
  };
}

/* ---------- formulário de pedido ---------- */

export function emptyDraft(): PdvDraft {
  return {
    cart: {},
    extraItems: [],
    customer: '',
    phone: '',
    address: '',
    addressNumber: '',
    cep: '',
    neighborhood: '',
    city: '',
    state: '',
    complement: '',
    fulfillment: 'delivery',
    selectedTable: null,
    payment: 'Pix',
    note: '',
    deliveryFee: null,
    deliveryFeedback: '',
    savedAt: ''
  };
}

/**
 * Ponto de partida para editar um pedido já feito. Itens do cardápio com o preço
 * de hoje voltam ao carrinho; o resto (preço diferente, item avulso) é preservado
 * como item avulso para não alterar o valor combinado com o cliente.
 */
export function draftFromOrder(order: PdvOrder, catalog: MenuCatalogProduct[]): PdvDraft {
  const cart: Record<string, number> = {};
  const extraItems: DraftExtraItem[] = [];
  (order.lineItems ?? []).forEach((item, index) => {
    const product = item.productId ? catalog.find((candidate) => candidate.id === item.productId) : undefined;
    if (product && product.price === item.unitPrice && !item.options?.length && !item.note)
      cart[product.id] = (cart[product.id] || 0) + item.quantity;
    // Produto com complementos ou observação: volta como item com as mesmas escolhas.
    else if (item.options?.length || item.note)
      extraItems.push({
        id: `existing-${order.id}-${index}`,
        name: item.name,
        price: item.unitPrice,
        productId: item.productId || undefined,
        quantity: item.quantity,
        options: item.options,
        note: item.note
      });
    else
      extraItems.push({
        id: `existing-${order.id}-${index}`,
        name: item.quantity > 1 ? `${item.quantity}x ${item.name}` : item.name,
        price: item.total
      });
  });

  const fulfillment = orderFulfillment(order);
  const delivery = fulfillment === 'delivery';
  const draft: PdvDraft = {
    ...emptyDraft(),
    cart,
    extraItems,
    customer: order.customer,
    phone: order.phone === 'Telefone não informado' ? '' : order.phone,
    payment: order.payment,
    note: order.note ?? '',
    complement: order.complement ?? '',
    fulfillment,
    selectedTable: fulfillment === 'table' ? (order.tableNumber ?? null) : null,
    deliveryFee: delivery ? (order.deliveryFee ?? null) : null,
    deliveryFeedback:
      delivery && order.deliveryFee !== undefined ? `Sua taxa de entrega fica em ${money(order.deliveryFee)}` : ''
  };
  if (delivery) {
    draft.address = order.deliveryAddress?.street ?? order.address;
    draft.addressNumber = order.deliveryAddress?.number ?? '';
    draft.cep = order.deliveryAddress?.cep ?? '';
    draft.neighborhood = order.deliveryAddress?.neighborhood ?? '';
    draft.city = order.deliveryAddress?.city ?? '';
    draft.state = order.deliveryAddress?.state ?? '';
  }
  return draft;
}
