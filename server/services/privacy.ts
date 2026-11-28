import { randomUUID } from 'node:crypto';
import type {
  AbandonedCheckout,
  Business,
  Customer,
  MetaLead,
  Order,
  StorefrontOrder,
  StoredLead,
  User,
  WhatsAppMessage
} from '../../src/types';
import type { Campaign } from '../../src/utils/campanhas';
import { cashbackBalance } from '../../src/utils/cashback';
import { metaLeadContact, phoneKey } from '../../src/utils/crm';
import { mutateCollection, readCollectionBy } from '../database/repository';
import type { FiscalInvoice } from './fiscal/nfce';
import type { StoredAttendant } from './atendente';
import type { OnlineCharge } from './payments/charges';

/**
 * LGPD: exportação e anonimização dos dados de um cliente da loja (titular) e
 * exportação dos dados da conta do estabelecimento.
 *
 * O cliente é encontrado pelo telefone (com ou sem o 55), que é o que liga o
 * cadastro do CRM aos pedidos, checkouts, leads, mensagens e campanhas. Na
 * anonimização, o que é registro financeiro/fiscal (pedidos — inclusive os com
 * NFC-e —, notas e caixa) fica com os valores, mas sem nada que identifique a
 * pessoa; o resto (cadastro, checkouts abandonados, leads, conversas) é apagado.
 */

export const ANONYMOUS_NAME = 'Cliente removido';

export type PrivacyRequestType = 'customer_export' | 'customer_anonymize' | 'account_export';

/** Registro da solicitação, para comprovar o atendimento. Não guarda dado pessoal do titular. */
export interface PrivacyRequest {
  id: string;
  businessId: string;
  type: PrivacyRequestType;
  createdAt: string;
  requestedBy: { userId: string; name: string; email: string };
  /** Descrição sem dado pessoal (ex.: "Cliente com 4 pedidos"). */
  subject: string;
  /** Pedidos envolvidos (o número do pedido não identifica a pessoa). */
  orderNumbers?: number[];
  /** Quantos registros foram apagados ou anonimizados em cada lugar. */
  counts?: Record<string, number>;
}

const PRIVACY_REQUESTS = 'privacy-requests';
const ACTIVE_STATUSES = new Set(['waiting', 'preparing', 'delivery']);

/** Comparador de telefone do titular. Telefones curtos (cadastro importado) só batem quando iguais. */
function phoneMatcher(phone: string) {
  const key = phoneKey(phone);
  const raw = phone.trim();
  return (value: string | undefined) => {
    if (!value) return false;
    if (key.length >= 10) return phoneKey(value) === key;
    return Boolean(raw) && value.trim() === raw;
  };
}

async function findCustomer(businessId: string, customerId: string) {
  const customers = await readCollectionBy<Customer>('customers', 'businessId', businessId);
  const customer = customers.find((item) => item.id === customerId);
  if (!customer) return null;
  const matches = phoneMatcher(customer.phone);
  // Cadastros antigos do mesmo telefone (com e sem 55) são a mesma pessoa.
  const records = customers.filter((item) => item.id === customer.id || matches(item.phone));
  return { customer, records, matches };
}

/* ---------- exportação do titular ---------- */

const leadMatches = (lead: MetaLead, matches: (value?: string) => boolean) =>
  matches(metaLeadContact(lead.fields).phone);

/** Tudo o que a loja guarda sobre o cliente, em JSON legível. */
export async function exportCustomerData(
  business: Pick<Business, 'id' | 'name' | 'city' | 'state'>,
  customerId: string,
  now = new Date()
) {
  const found = await findCustomer(business.id, customerId);
  if (!found) return null;
  const { records, matches } = found;
  const [orders, checkouts, leads, metaLeads, messages, campaigns, invoices, attendant, charges] = await Promise.all([
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
    readCollectionBy<AbandonedCheckout>('abandoned-checkouts', 'businessId', business.id),
    readCollectionBy<StoredLead>('crm-leads', 'businessId', business.id),
    readCollectionBy<MetaLead>('meta-leads', 'businessId', business.id),
    readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id),
    readCollectionBy<Campaign>('crm-campaigns', 'businessId', business.id),
    readCollectionBy<FiscalInvoice>('fiscal-invoices', 'businessId', business.id),
    readCollectionBy<StoredAttendant>('ai-attendant', 'businessId', business.id),
    readCollectionBy<OnlineCharge>('online-payments', 'businessId', business.id)
  ]);
  const ids = new Set(records.map((item) => item.id));
  const own = orders
    .filter((order) => matches(order.customerPhone))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const orderIds = new Set(own.map((order) => order.id));
  const paused = Object.entries(attendant[0]?.paused ?? {}).filter(([contact]) => matches(contact));

  return {
    formato: 'MaisPedidos — dados do titular (LGPD, art. 18)',
    geradoEm: now.toISOString(),
    controlador: { estabelecimento: business.name, cidade: [business.city, business.state].filter(Boolean).join('/') },
    cadastro: records.map(({ businessId: _businessId, ...item }) => item),
    pedidos: own.map(({ businessId: _businessId, publicToken: _token, courierId: _courierId, ...order }) => order),
    cashback: cashbackBalance(own, now),
    avaliacoes: own.filter((order) => order.review).map((order) => ({ pedido: order.orderNumber, ...order.review })),
    checkoutsAbandonados: checkouts
      .filter(
        (item) =>
          matches(item.customerPhone) || (item.checkoutId && own.some((order) => order.checkoutId === item.checkoutId))
      )
      .map(({ businessId: _businessId, ...item }) => item),
    leads: [
      ...leads.filter((lead) => matches(lead.phone)).map(({ businessId: _businessId, ...lead }) => lead),
      ...metaLeads
        .filter((lead) => leadMatches(lead, matches))
        .map((lead) => ({
          id: lead.id,
          source: 'meta',
          fields: lead.fields,
          status: lead.status,
          createdAt: lead.createdAt || lead.receivedAt
        }))
    ],
    mensagensWhatsapp: messages
      .filter((message) => matches(message.from) || matches(message.to))
      .map(({ businessId: _businessId, providerId: _providerId, ...message }) => message),
    campanhas: campaigns.flatMap((campaign) =>
      campaign.recipients
        .filter((item) => ids.has(item.customerId) || matches(item.phone))
        .map((item) => ({
          campanha: campaign.name,
          criadaEm: campaign.createdAt,
          mensagemEnviadaEm: item.sentAt ?? null
        }))
    ),
    notasFiscais: invoices
      .filter((invoice) => orderIds.has(invoice.orderId))
      .map((invoice) => ({
        pedido: invoice.orderNumber,
        numero: invoice.number,
        serie: invoice.series,
        chave: invoice.accessKey,
        situacao: invoice.status,
        ambiente: invoice.environment,
        emitidaEm: invoice.createdAt
      })),
    // Pagamentos online (Pix automático, maquininha): valores, situação e o CPF informado, sem ids internos do provedor.
    pagamentosOnline: charges
      .filter((charge) => orderIds.has(charge.orderId))
      .map((charge) => ({
        tipo: charge.kind,
        provedor: charge.provider,
        situacao: charge.status,
        valor: charge.amountCents / 100,
        cpfInformado: charge.payerDocument,
        criadoEm: charge.createdAt,
        pagoEm: charge.paidAt
      })),
    consentimentos: {
      observacao:
        'O sistema não guarda consentimentos de marketing separados. As mensagens e campanhas enviadas pelo WhatsApp aparecem acima.',
      atendenteIaPausadoAte: paused.map(([, until]) => until)
    }
  };
}

/* ---------- anonimização do titular ---------- */

export type AnonymizeResult =
  | { error: string; status: number }
  | { counts: Record<string, number>; orderNumbers: number[] };

/** Pedido mantido para o caixa, os relatórios e o fisco, sem nada que identifique o cliente. */
function anonymousOrder(order: StorefrontOrder, now: string): StorefrontOrder {
  const {
    address: _address,
    addressText: _addressText,
    note: _note,
    cancelMessage: _cancelMessage,
    checkoutId: _checkoutId,
    ...rest
  } = order;
  return {
    ...rest,
    customerName: ANONYMOUS_NAME,
    customerPhone: '',
    items: order.items.map(({ note: _itemNote, ...item }) => item),
    // A nota da avaliação fica (estatística da loja); o comentário, que pode identificar a pessoa, sai.
    review: order.review ? { rating: order.review.rating, createdAt: order.review.createdAt } : undefined,
    updatedAt: now
  } as StorefrontOrder;
}

/**
 * Apaga ou anonimiza os dados do cliente em todas as coleções da loja. Recusa se houver
 * pedido em andamento (a entrega ainda precisa do endereço e do telefone).
 */
export async function anonymizeCustomer(
  businessId: string,
  customerId: string,
  now = new Date()
): Promise<AnonymizeResult> {
  const found = await findCustomer(businessId, customerId);
  if (!found) return { error: 'Cliente não encontrado.', status: 404 };
  const { records, matches } = found;
  const stamp = now.toISOString();
  const customerIds = new Set(records.map((item) => item.id));
  const anonymousId = `removido-${randomUUID()}`;
  const counts: Record<string, number> = {};

  const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId);
  const own = orders.filter((order) => matches(order.customerPhone));
  const active = own.find((order) => ACTIVE_STATUSES.has(order.status));
  if (active)
    return {
      error: `O pedido #${active.orderNumber} ainda está em andamento. Conclua ou cancele antes de excluir os dados.`,
      status: 409
    };
  const orderIds = new Set(own.map((order) => order.id));
  const checkoutIds = new Set(own.map((order) => order.checkoutId).filter(Boolean));

  counts.pedidos =
    (await mutateCollection<StorefrontOrder, number>('storefront-orders', (items) => {
      let changed = 0;
      const next = items.map((order) => {
        if (order.businessId !== businessId || !(orderIds.has(order.id) || matches(order.customerPhone))) return order;
        changed += 1;
        return anonymousOrder(order, stamp);
      });
      return changed ? { items: next, result: changed } : null;
    })) ?? 0;

  // Pagamentos online: o registro financeiro fica (valor e situação), o CPF do pagador sai.
  counts.pagamentos =
    (await mutateCollection<OnlineCharge, number>('online-payments', (items) => {
      let changed = 0;
      const next = items.map((charge) => {
        if (charge.businessId !== businessId || !orderIds.has(charge.orderId) || !charge.payerDocument) return charge;
        changed += 1;
        const { payerDocument: _document, ...rest } = charge;
        return rest;
      });
      return changed ? { items: next, result: changed } : null;
    })) ?? 0;

  // Base de análise: o id do cliente tem o telefone (site-<loja>-<telefone>).
  counts.analise =
    (await mutateCollection<Order, number>('orders', (items) => {
      let changed = 0;
      const next = items.map((order) => {
        if (order.businessId !== businessId || !(customerIds.has(order.customerId) || orderIds.has(order.id)))
          return order;
        changed += 1;
        return { ...order, customerId: anonymousId };
      });
      return changed ? { items: next, result: changed } : null;
    })) ?? 0;

  const remove = async <T extends { id: string; businessId: string }>(name: string, hit: (item: T) => boolean) =>
    (await mutateCollection<T, number>(name, (items) => {
      const next = items.filter((item) => !(item.businessId === businessId && hit(item)));
      return next.length === items.length ? null : { items: next, result: items.length - next.length };
    })) ?? 0;

  counts.cadastro = await remove<Customer>('customers', (item) => customerIds.has(item.id) || matches(item.phone));
  counts.checkoutsAbandonados = await remove<AbandonedCheckout>(
    'abandoned-checkouts',
    (item) => matches(item.customerPhone) || checkoutIds.has(item.checkoutId)
  );
  counts.leads = await remove<StoredLead>('crm-leads', (item) => matches(item.phone));
  counts.leadsMeta = await remove<MetaLead>('meta-leads', (item) => leadMatches(item, matches));
  counts.rascunhosDePedido = await remove<{ id: string; businessId: string; contact: string }>('order-drafts', (item) =>
    matches(item.contact)
  );
  counts.mensagens = await remove<WhatsAppMessage>(
    'whatsapp-messages',
    (item) => matches(item.from) || matches(item.to)
  );

  // Campanhas: o envio continua contando nos resultados, mas sem nome nem telefone.
  counts.campanhas =
    (await mutateCollection<Campaign, number>('crm-campaigns', (items) => {
      let changed = 0;
      const next = items.map((campaign) => {
        if (campaign.businessId !== businessId) return campaign;
        let touched = false;
        const recipients = campaign.recipients.map((item) => {
          if (!(customerIds.has(item.customerId) || matches(item.phone))) return item;
          touched = true;
          return { ...item, customerId: anonymousId, name: ANONYMOUS_NAME, phone: '' };
        });
        if (!touched) return campaign;
        changed += 1;
        return { ...campaign, recipients };
      });
      return changed ? { items: next, result: changed } : null;
    })) ?? 0;

  // Atendente de IA: a pausa por contato é guardada pelo telefone.
  counts.atendenteIa =
    (await mutateCollection<StoredAttendant, number>('ai-attendant', (items) => {
      let changed = 0;
      const next = items.map((item) => {
        if (item.businessId !== businessId) return item;
        const entries = Object.entries(item.paused ?? {});
        const kept = entries.filter(([contact]) => !matches(contact));
        if (kept.length === entries.length) return item;
        changed += entries.length - kept.length;
        return { ...item, paused: Object.fromEntries(kept) };
      });
      return changed ? { items: next, result: changed } : null;
    })) ?? 0;

  return { counts, orderNumbers: own.map((order) => order.orderNumber).sort((a, b) => a - b) };
}

/* ---------- registro das solicitações ---------- */

export async function recordPrivacyRequest(request: Omit<PrivacyRequest, 'id' | 'createdAt'>, now = new Date()) {
  const entry: PrivacyRequest = { ...request, id: randomUUID(), createdAt: now.toISOString() };
  await mutateCollection<PrivacyRequest, undefined>(PRIVACY_REQUESTS, (items) => ({
    items: [...items, entry],
    result: undefined
  }));
  return entry;
}

export async function privacyRequests(businessId: string) {
  return (await readCollectionBy<PrivacyRequest>(PRIVACY_REQUESTS, 'businessId', businessId)).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

/* ---------- exportação da conta ---------- */

/** Coleções da loja (por businessId) que entram na exportação do dono. */
const BUSINESS_COLLECTIONS = [
  'storefront-settings',
  'storefront-delivery',
  'menu-products',
  'menu-categories',
  'products',
  'storefront-orders',
  'orders',
  'customers',
  'coupons',
  'promotions',
  'couriers',
  'crm-leads',
  'platform-sales',
  'meta-leads',
  'crm-campaigns',
  'whatsapp-messages',
  'order-drafts',
  'abandoned-checkouts',
  'cash-sessions',
  'fiscal-settings',
  'fiscal-invoices',
  'ai-attendant',
  'diagnostics',
  'privacy-requests'
];

// Credenciais nunca saem na exportação: tokens de integração, senhas, segredos e chaves criptografadas.
const SECRET_FIELD = /token|secret|password|encrypted|apikey|api_key/i;

/** Copia o valor tirando os campos de credenciais, em qualquer profundidade. */
export function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !SECRET_FIELD.test(key))
      .map(([key, item]) => [key, withoutSecrets(item)])
  );
}

/**
 * Dados da conta (de qualquer pessoa logada) e, para o dono, os da loja inteira.
 * Senhas, segredos da verificação em duas etapas e tokens de integração não entram.
 */
export async function exportAccountData(user: User, business: Business | null, isOwner: boolean, now = new Date()) {
  const { password: _password, ...account } = user;
  const subscriptions = await readCollectionBy<Record<string, unknown>>('subscriptions', 'userId', user.id);
  const base = {
    formato: 'MaisPedidos — dados da conta (LGPD, art. 18)',
    geradoEm: now.toISOString(),
    conta: withoutSecrets(account),
    assinaturas: withoutSecrets(subscriptions)
  };
  if (!isOwner || !business) return { ...base, observacao: 'Os dados da loja ficam com o dono do estabelecimento.' };
  const collections: Record<string, unknown> = {};
  for (const name of BUSINESS_COLLECTIONS) {
    const items = await readCollectionBy<Record<string, unknown>>(name, 'businessId', business.id);
    if (items.length) collections[name] = withoutSecrets(items);
  }
  const team = (await readCollectionBy<User>('users', 'businessId', business.id))
    .filter((item) => item.id !== user.id)
    .map((item) => ({
      id: item.id,
      name: item.name,
      email: item.email,
      teamRole: item.teamRole,
      createdAt: item.createdAt
    }));
  return { ...base, estabelecimento: withoutSecrets(business), equipe: team, colecoes: collections };
}
