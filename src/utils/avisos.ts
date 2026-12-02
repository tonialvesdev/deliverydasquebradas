import type { OrderFulfillment, StorefrontOrder, StorefrontOrderStatus } from '../types';

/**
 * Avisos de status no WhatsApp: a mensagem que o cliente recebe quando o pedido muda de etapa.
 *
 * Pela regra da WhatsApp Cloud API, a empresa só pode mandar texto livre dentro de 24 horas depois da última
 * mensagem do cliente. Fora dessa janela só vale um modelo (template) aprovado pela Meta: por isso cada etapa
 * tem o texto livre e, opcionalmente, o nome do modelo, o idioma e quais dados do pedido entram em {{1}}, {{2}}…
 */

export type NoticeStep = 'received' | 'accepted' | 'out_for_delivery' | 'ready_for_pickup' | 'finished' | 'cancelled';

/** Dados do pedido que podem entrar na mensagem ({cliente}) ou nos parâmetros do modelo. */
export type NoticeVariable =
  | 'cliente'
  | 'pedido'
  | 'loja'
  | 'link'
  | 'total'
  | 'motivo'
  | 'entregador'
  | 'previsao'
  | 'resumo'
  | 'conclusao'
  | 'avaliacao';

export const NOTICE_VARIABLES: { id: NoticeVariable; label: string; example: string }[] = [
  { id: 'cliente', label: 'Nome do cliente', example: 'Ana' },
  { id: 'pedido', label: 'Número do pedido', example: '2041' },
  { id: 'loja', label: 'Nome da loja', example: 'Pizzaria Bella' },
  { id: 'link', label: 'Link de acompanhamento', example: 'https://seusite.com/pedido/status/…' },
  { id: 'total', label: 'Total do pedido', example: 'R$ 58,90' },
  { id: 'motivo', label: 'Motivo do cancelamento', example: 'Cliente desistiu' },
  {
    id: 'entregador',
    label: 'Quem leva o pedido (some se nenhum entregador foi escolhido)',
    example: 'Quem está levando: Leandro, contato (21) 98888-7777.'
  },
  {
    id: 'previsao',
    label: 'Previsão de entrega ou retirada (pela fila da cozinha, se ligada)',
    example: 'Previsão: cerca de 45 min.'
  },
  {
    id: 'resumo',
    label: 'Resumo do pedido (itens, nome, endereço, pagamento, total e situação)',
    example:
      '1x Pizza Grande (Calabresa)\n2x Coca-Cola 2L\nNome: Ana\nEntrega: Rua das Flores, 120 – Centro\nPagamento: Dinheiro (troco para R$ 100,00)\nTotal: R$ 87,50\nStatus: em produção'
  },
  {
    id: 'conclusao',
    label: 'Como terminou: "Pedido entregue" (entrega) ou "Retirada feita" (retirada)',
    example: 'Pedido entregue'
  },
  {
    id: 'avaliacao',
    label: 'Pedido de avaliação com o link (só na conclusão; some se o pedido já foi avaliado)',
    example: 'Conta pra gente como foi, leva 10 segundos: https://seusite.com/pedido/status/…'
  }
];

export const NOTICE_STEPS: { id: NoticeStep; label: string; when: string; defaultText: string }[] = [
  {
    id: 'received',
    label: 'Pedido recebido',
    when: 'Quando o pedido chega e ainda espera o aceite da loja (com o aceite automático, vai o "Pedido aceito").',
    defaultText: 'Olá, {cliente}! Recebemos seu pedido #{pedido} na {loja}. 🧾\n\n{resumo}\n\nAcompanhe: {link}'
  },
  {
    id: 'accepted',
    label: 'Pedido aceito',
    when: 'Quando o pedido é aceito e entra em preparo (com o aceite automático, logo que o pedido chega).',
    defaultText:
      'Olá, {cliente}! Seu pedido #{pedido} na {loja} foi aceito e já está em produção. {previsao}\n\n{resumo}\n\nAcompanhe: {link}'
  },
  {
    id: 'out_for_delivery',
    label: 'Saiu para entrega',
    when: 'Quando um pedido de entrega sai com o entregador.',
    defaultText: 'Boa notícia, {cliente}! Seu pedido #{pedido} saiu para entrega. {entregador} Acompanhe: {link}'
  },
  {
    id: 'ready_for_pickup',
    label: 'Pronto para retirada',
    when: 'Quando um pedido de retirada fica pronto.',
    defaultText: '{cliente}, seu pedido #{pedido} está pronto para retirada na {loja}. Pode vir buscar!'
  },
  {
    id: 'finished',
    label: 'Pedido entregue / retirada feita',
    when: 'Quando o pedido vai para Entregues: na entrega sai "Pedido entregue"; na retirada, "Retirada feita".',
    defaultText:
      '{conclusao}! ✅ Pedido #{pedido}. Agradecemos a preferência, {cliente}, e bom apetite! 😋🍽️\n\n{avaliacao}\n\nAté a próxima! 💚 {loja}'
  },
  {
    id: 'cancelled',
    label: 'Pedido cancelado',
    when: 'Quando o pedido é cancelado pela mudança de etapa (veja a observação abaixo).',
    defaultText: '{cliente}, infelizmente o pedido #{pedido} na {loja} foi cancelado. {motivo}'
  }
];

/** Textos padrão de versões anteriores: quem nunca mexeu neles recebe o padrão atual. */
const LEGACY_DEFAULTS: Partial<Record<NoticeStep, string[]>> = {
  accepted: [
    'Olá, {cliente}! Seu pedido #{pedido} na {loja} foi aceito e já está em preparo. Acompanhe: {link}',
    'Olá, {cliente}! Seu pedido #{pedido} na {loja} foi aceito e já está em preparo. {previsao} Acompanhe: {link}'
  ],
  out_for_delivery: ['Boa notícia, {cliente}! Seu pedido #{pedido} saiu para entrega. Acompanhe: {link}'],
  finished: [
    'Pedido #{pedido} concluído. Obrigado pela preferência, {cliente}! Até a próxima. {loja}',
    '{conclusao}! ✅ Pedido #{pedido}. Obrigado pela preferência, {cliente}! Até a próxima. {loja}',
    '{conclusao}! ✅ Pedido #{pedido}. Obrigado pela preferência, {cliente}!\n\n{avaliacao}\n\nAté a próxima. {loja}'
  ]
};

export interface NoticeStepConfig {
  enabled: boolean;
  /** Texto livre, usado dentro da janela de 24 horas. */
  text: string;
  /** Modelo aprovado na Meta, usado fora da janela de 24 horas. */
  templateName: string;
  /** Idioma do modelo, como cadastrado na Meta (pt_BR). */
  templateLanguage: string;
  /** Dado que entra em cada parâmetro do corpo do modelo, na ordem: {{1}}, {{2}}… */
  templateParams: NoticeVariable[];
}

export interface NoticeSettings {
  steps: Record<NoticeStep, NoticeStepConfig>;
}

export const defaultNotices = (enabled = false): NoticeSettings => ({
  steps: Object.fromEntries(
    NOTICE_STEPS.map((step) => [
      step.id,
      { enabled, text: step.defaultText, templateName: '', templateLanguage: 'pt_BR', templateParams: [] }
    ])
  ) as unknown as Record<NoticeStep, NoticeStepConfig>
});

/**
 * Lojas criadas a partir deste dia começam com os avisos ao cliente ligados. As mais antigas, que nunca
 * salvaram os avisos, continuam como estavam (desligados) para não começarem a mandar mensagens de surpresa.
 */
export const NOTICES_ON_BY_DEFAULT_SINCE = '2026-11-24';
export const noticesOnByDefault = (businessCreatedAt?: string) =>
  Boolean(businessCreatedAt && businessCreatedAt.slice(0, 10) >= NOTICES_ON_BY_DEFAULT_SINCE);

const isVariable = (value: unknown): value is NoticeVariable =>
  NOTICE_VARIABLES.some((variable) => variable.id === value);
const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Aceita só o formato esperado: o que não veio (ou veio errado) continua como estava. */
export function sanitizeNotices(value: unknown, previous: NoticeSettings = defaultNotices()): NoticeSettings {
  const input =
    value && typeof value === 'object'
      ? ((value as { steps?: Record<string, Partial<NoticeStepConfig>> }).steps ?? {})
      : {};
  const steps = {} as Record<NoticeStep, NoticeStepConfig>;
  for (const step of NOTICE_STEPS) {
    const before = previous.steps[step.id];
    const raw = input[step.id];
    if (!raw || typeof raw !== 'object') {
      steps[step.id] = before;
      continue;
    }
    const typed = clip(raw.text, 1000);
    // Texto padrão antigo, nunca editado: ganha o padrão novo (com o entregador e a previsão).
    const text = LEGACY_DEFAULTS[step.id]?.includes(typed) ? step.defaultText : typed;
    const name = clip(raw.templateName, 512).toLowerCase();
    const language = clip(raw.templateLanguage, 12);
    steps[step.id] = {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : before.enabled,
      text: text || before.text,
      // Nome de modelo da Meta: minúsculas, números e sublinhado.
      templateName: /^[a-z0-9_]*$/.test(name) ? name : before.templateName,
      templateLanguage: /^[a-z]{2}(_[A-Z]{2})?$/.test(language) ? language : before.templateLanguage,
      templateParams: Array.isArray(raw.templateParams)
        ? raw.templateParams.filter(isVariable).slice(0, 8)
        : before.templateParams
    };
  }
  return { steps };
}

/** Etapa do aviso para o status do pedido, ou null quando não há aviso (aguardando aceite, mesa). */
export function noticeStepFor(order: {
  status: StorefrontOrderStatus;
  fulfillment: OrderFulfillment;
}): NoticeStep | null {
  if (order.fulfillment === 'table') return null;
  if (order.status === 'waiting') return 'received';
  if (order.status === 'preparing') return 'accepted';
  // Pronto: na retirada o cliente já pode vir buscar; na entrega, o aviso é quando sair (etapa "em rota").
  if (order.status === 'ready') return order.fulfillment === 'pickup' ? 'ready_for_pickup' : null;
  if (order.status === 'delivery') return order.fulfillment === 'pickup' ? 'ready_for_pickup' : 'out_for_delivery';
  if (order.status === 'finished') return 'finished';
  if (order.status === 'cancelled') return 'cancelled';
  return null;
}

/** Troca {cliente}, {pedido}… pelo valor; o que ficar sem valor some e os espaços sobrando são arrumados. */
export function renderNotice(text: string, values: Record<NoticeVariable, string>) {
  return text
    .replace(/\{(\w+)\}/g, (match, name: string) => (isVariable(name) ? values[name] : match))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,!?])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Valores dos parâmetros do modelo. A Meta recusa parâmetro vazio, com quebra de linha, tabulação
 * ou mais de quatro espaços seguidos.
 */
export function templateValues(params: NoticeVariable[], values: Record<NoticeVariable, string>) {
  return params.map((name) => values[name].replace(/\s+/g, ' ').trim().slice(0, 1024) || '-');
}

/** "Pedido entregue" na entrega, "Retirada feita" na retirada (e "Pedido concluído" no resto). */
/** Pedido de avaliação no aviso de conclusão: o link abre a página do pedido, onde o cliente dá a nota. */
export const reviewPhrase = (link: string) => (link ? `Conta pra gente como foi, leva 10 segundos: ${link}` : '');

export function conclusionPhrase(fulfillment: OrderFulfillment) {
  if (fulfillment === 'delivery') return 'Pedido entregue';
  if (fulfillment === 'pickup') return 'Retirada feita';
  return 'Pedido concluído';
}

/** Telefone do entregador para o cliente: (21) 98888-7777. */
export function courierContact(phone?: string) {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return '';
}

/** Telefone para mostrar na tela: (21) 98888-7777; o que não for telefone brasileiro fica como veio. */
export const phoneDisplay = (phone: string) => courierContact(phone) || phone;

/**
 * Frase do entregador para o aviso: o primeiro nome (o cliente não precisa do nome completo) e o contato dele,
 * para o cliente combinar a entrega direto ("estou no portão", "o interfone não funciona").
 */
export function courierPhrase(courierName?: string, courierPhone?: string) {
  const first = courierName?.trim().split(/\s+/)[0];
  if (!first) return '';
  const contact = courierContact(courierPhone);
  return contact ? `Quem está levando: ${first}, contato ${contact}.` : `Quem está levando: ${first}.`;
}

export const forecastPhrase = (minutes?: number) =>
  minutes && minutes > 0 ? `Previsão: cerca de ${Math.round(minutes)} min.` : '';

/**
 * Número do pedido para o cliente: o da comanda (que recomeça todo dia, se a loja escolheu assim) ou, sem ele,
 * o número do pedido. É o mesmo da comanda impressa, do PDV e dos avisos no WhatsApp.
 */
export const customerOrderNumber = (order: { ticketNumber?: number; orderNumber: number }) =>
  order.ticketNumber ?? order.orderNumber;

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Situação do pedido no resumo, em palavras do cliente. */
export function orderStatusLabel(
  order: Pick<StorefrontOrder, 'status' | 'fulfillment' | 'awaitingPayment' | 'scheduledFor'>
) {
  if (order.status === 'waiting')
    return order.awaitingPayment
      ? 'aguardando o pagamento do Pix'
      : order.scheduledFor
        ? 'agendado'
        : 'aguardando a confirmação da loja';
  if (order.status === 'preparing') return 'em produção';
  if (order.status === 'ready')
    return order.fulfillment === 'delivery' ? 'pronto, aguardando o entregador' : 'pronto para retirada';
  if (order.status === 'delivery')
    return order.fulfillment === 'delivery' ? 'saiu para entrega' : 'pronto para retirada';
  if (order.status === 'finished') return 'concluído';
  return 'cancelado';
}

/**
 * Resumo do pedido para o WhatsApp: itens (com as escolhas), nome, endereço (na entrega), pagamento, total e
 * situação, uma informação por linha.
 */
export function orderSummary(
  order: Pick<
    StorefrontOrder,
    | 'items'
    | 'customerName'
    | 'fulfillment'
    | 'address'
    | 'addressText'
    | 'tableNumber'
    | 'payment'
    | 'paymentLabel'
    | 'changeFor'
    | 'paidAt'
    | 'total'
    | 'totalPending'
    | 'status'
    | 'awaitingPayment'
    | 'scheduledFor'
  >
) {
  const lines = order.items.map((item) => {
    const options = (item.options ?? [])
      .map((option) => (option.quantity && option.quantity > 1 ? `${option.quantity}x ${option.name}` : option.name))
      .join(', ');
    return `${item.quantity}x ${item.name}${options ? ` (${options})` : ''}${item.note ? ` – obs.: ${item.note}` : ''}`;
  });
  lines.push(`Nome: ${order.customerName}`);
  if (order.fulfillment === 'delivery') {
    const address = order.address;
    const text = address?.street
      ? `${address.street}, ${address.number} – ${address.neighborhood}${address.complement ? ` (${address.complement})` : ''}`
      : order.addressText || '';
    if (text) lines.push(`Entrega: ${text}`);
  } else if (order.fulfillment === 'pickup') lines.push('Retirada no balcão');
  else if (order.tableNumber) lines.push(`Mesa ${order.tableNumber}`);
  const method =
    order.paymentLabel ?? (order.payment === 'pix' ? 'Pix' : order.payment === 'card' ? 'Cartão' : 'Dinheiro');
  const change = order.payment === 'cash' && order.changeFor ? ` (troco para ${brl(order.changeFor)})` : '';
  lines.push(`Pagamento: ${method}${change}${order.paidAt ? ' – pago' : ''}`);
  if (!order.totalPending) lines.push(`Total: ${brl(order.total)}`);
  lines.push(`Status: ${orderStatusLabel(order)}`);
  return lines.join('\n');
}
