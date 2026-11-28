import type {
  CrmCustomer,
  CrmCustomerOrder,
  CrmLead,
  Customer,
  MetaLead,
  StorefrontOrder,
  StoredLead,
  WhatsAppMessage,
  WhatsappLeadSuggestion
} from '../../src/types';
import { itemLabel } from '../../src/utils/productOptions';
import { lifecycleStage, looksLikePurchaseInterest, metaLeadContact, phoneKey } from '../../src/utils/crm';
import { countsAsSale, SALES_CHANNELS, salesChannel } from '../../src/utils/canalDeVenda';

/**
 * Montagem dos dados do CRM a partir do que o sistema já guarda: clientes,
 * pedidos, leads da Meta, leads do CRM e conversas do WhatsApp. Funções puras,
 * para serem testadas sem banco.
 */

/** Pedidos que contam para o relacionamento: sem cancelados e sem valor a confirmar. */
const counts = countsAsSale;

function ordersByPhone(orders: StorefrontOrder[]) {
  const map = new Map<string, StorefrontOrder[]>();
  for (const order of orders) {
    const digits = phoneKey(order.customerPhone);
    if (digits.length < 10 || !counts(order)) continue;
    map.set(digits, [...(map.get(digits) ?? []), order]);
  }
  return map;
}

/** Clientes com a etapa no relacionamento, do pedido mais recente para o mais antigo. */
export function crmCustomers(customers: Customer[], orders: StorefrontOrder[], now = new Date()): CrmCustomer[] {
  const byPhone = ordersByPhone(orders);
  return customers
    .filter((customer) => customer.totalOrders > 0)
    .map((customer) => {
      const own = byPhone.get(phoneKey(customer.phone)) ?? [];
      // Clientes importados de planilha não têm pedidos no sistema: vale a data do último pedido informada.
      const dates = own.length ? own.map((order) => order.createdAt) : [customer.lastOrderAt].filter(Boolean);
      const { stage, daysSinceLast } = lifecycleStage(dates, now);
      const sorted = [...dates].sort();
      return {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        totalOrders: customer.totalOrders,
        totalSpent: customer.totalSpent,
        averageTicket: customer.averageTicket,
        firstOrderAt: sorted[0] ?? customer.createdAt,
        lastOrderAt: sorted[sorted.length - 1] ?? customer.lastOrderAt,
        stage,
        daysSinceLast: Number.isFinite(daysSinceLast) ? daysSinceLast : null,
        tags: customer.tags ?? [],
        notes: customer.notes ?? '',
        channels: SALES_CHANNELS.filter((channel) => own.some((order) => salesChannel(order) === channel))
      };
    })
    .sort((a, b) => b.lastOrderAt.localeCompare(a.lastOrderAt));
}

/** Histórico de pedidos do cliente (inclusive cancelados, para a loja ver tudo) e o último endereço. */
export function customerHistory(customer: Customer, orders: StorefrontOrder[]) {
  const digits = phoneKey(customer.phone);
  const own = orders
    .filter((order) => phoneKey(order.customerPhone) === digits)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const history: CrmCustomerOrder[] = own.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    total: order.total,
    status: order.status,
    source: order.source ?? 'site',
    channel: salesChannel(order),
    ...(order.socialAd ? { fromAd: true } : {}),
    fulfillment: order.fulfillment,
    items: order.items.map((item) => `${item.quantity}x ${itemLabel(item)}`).join(', '),
    couponCode: order.couponCode,
    review: order.review
  }));
  const withAddress = own.find((order) => order.address || order.addressText);
  const address = withAddress?.address;
  const lastAddress = address
    ? `${address.street}, ${address.number}${address.complement ? ` (${address.complement})` : ''} · ${address.neighborhood} · ${address.city}/${address.state}`
    : (withAddress?.addressText ?? '');
  return { orders: history, lastAddress };
}

/**
 * Leads do funil. Um lead vira "Ganhou" sozinho quando o mesmo telefone faz um pedido
 * depois de o lead entrar (a não ser que a loja o tenha marcado como perdido).
 */
export function crmLeads(stored: StoredLead[], metaLeads: MetaLead[], orders: StorefrontOrder[]): CrmLead[] {
  const byPhone = ordersByPhone(orders);
  const wonBy = (phone: string, since: string) => {
    const digits = phoneKey(phone);
    if (digits.length < 10) return undefined;
    return (byPhone.get(digits) ?? [])
      .filter((order) => order.createdAt >= since)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  };
  const withWin = (lead: CrmLead): CrmLead => {
    if (lead.status === 'lost') return lead;
    const order = wonBy(lead.phone, lead.createdAt);
    return order ? { ...lead, status: 'won', wonOrderNumber: order.orderNumber } : lead;
  };
  const own = stored.map(
    (lead): CrmLead => ({
      id: lead.id,
      source: lead.source,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      status: lead.status,
      notes: lead.notes,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt
    })
  );
  const meta = metaLeads.map((lead): CrmLead => {
    const contact = metaLeadContact(lead.fields);
    return {
      id: `meta:${lead.id}`,
      source: 'meta',
      ...contact,
      status: lead.status,
      notes: '',
      createdAt: lead.createdAt || lead.receivedAt,
      updatedAt: lead.receivedAt,
      details: lead.fields
    };
  });
  return [...own, ...meta].map(withWin).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Conversas recentes do WhatsApp de quem ainda não é cliente nem lead e parece querer comprar
 * (cardápio, preço, entrega...): são oportunidades para colocar no funil. Uma por número, a mais
 * recente com interesse. Números que a loja mandou ignorar não voltam.
 */
export function whatsappSuggestions(
  messages: WhatsAppMessage[],
  customers: Customer[],
  leads: CrmLead[],
  now = new Date(),
  days = 7,
  ignored: string[] = []
): WhatsappLeadSuggestion[] {
  const known = new Set(
    [
      ...customers.map((customer) => phoneKey(customer.phone)),
      ...leads.map((lead) => phoneKey(lead.phone)),
      ...ignored.map(phoneKey)
    ].filter((digits) => digits.length >= 10)
  );
  const since = now.getTime() - days * 86_400_000;
  const latest = new Map<string, WhatsappLeadSuggestion>();
  for (const message of messages) {
    if (message.direction !== 'incoming' || Date.parse(message.createdAt) < since) continue;
    const digits = phoneKey(message.from);
    if (digits.length < 10 || known.has(digits) || !looksLikePurchaseInterest(message.text)) continue;
    const current = latest.get(digits);
    if (current && current.lastMessageAt >= message.createdAt) continue;
    latest.set(digits, {
      phone: message.from,
      name: message.contactName || '',
      lastMessageAt: message.createdAt,
      preview: message.text.slice(0, 120)
    });
  }
  return [...latest.values()].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)).slice(0, 20);
}
