import type { AbandonedCheckout, StorefrontOrder } from '../types';
import { CASHBACK_PAUSED, cashbackBalance } from './cashback';
import { phoneKey, whatsappNumber } from './crm';
import { saoPauloDay } from './orderStatus';
import { weekMinute } from './horario';

/**
 * Automações do CRM: mensagens que saem sozinhas pelo WhatsApp da loja (e avisos para o dono).
 * Aqui ficam as regras de quem recebe o quê e quando — funções puras, usadas pelo servidor (que envia)
 * e pelo painel (que mostra e configura). O envio, o registro e a medição ficam em server/services/automations.ts.
 */

export type AutomationKind =
  | 'abandoned_cart'
  | 'reactivation'
  | 'second_order'
  | 'review_request'
  | 'cashback_expiring'
  | 'bad_review_alert'
  | 'daily_summary';

/** marketing: oferta (precisa de consentimento e respeita o limite semanal); service: sobre um pedido do cliente; owner: para o dono. */
export type AutomationAudience = 'marketing' | 'service' | 'owner';

export type AutomationVariable =
  | 'cliente'
  | 'loja'
  | 'link'
  | 'cupom'
  | 'desconto'
  | 'validade'
  | 'saldo'
  | 'vencimento'
  | 'pedido'
  | 'nota'
  | 'comentario'
  | 'resumo';

export const AUTOMATION_VARIABLES: Record<AutomationVariable, string> = {
  cliente: 'primeiro nome do cliente',
  loja: 'nome da loja',
  link: 'link do cardápio (ou do pedido)',
  cupom: 'código do cupom pessoal',
  desconto: 'desconto do cupom (ex.: 10%)',
  validade: 'último dia do cupom',
  saldo: 'saldo de cashback',
  vencimento: 'dia em que o cashback vence',
  pedido: 'número do pedido',
  nota: 'nota da avaliação',
  comentario: 'comentário da avaliação',
  resumo: 'números do dia'
};

export type AutomationDefinition = {
  id: AutomationKind;
  label: string;
  /** Quando dispara, em uma frase. */
  when: string;
  /** Por que vale a pena (aparece no painel). */
  why: string;
  audience: AutomationAudience;
  variables: AutomationVariable[];
  defaultText: string;
  /** Quais números a loja pode ajustar nesta automação. */
  fields: ('delayMinutes' | 'days' | 'coupon' | 'time')[];
};

export const AUTOMATIONS: AutomationDefinition[] = [
  {
    id: 'abandoned_cart',
    label: 'Carrinho abandonado',
    when: 'Cliente informou o WhatsApp no cardápio e não finalizou o pedido.',
    why: 'É o cliente mais quente que existe: já escolheu e só não terminou.',
    audience: 'service',
    variables: ['cliente', 'loja', 'link'],
    defaultText: 'Oi, {cliente}! Vimos que seu pedido na {loja} ficou pela metade. Ele está guardado aqui: {link}',
    fields: ['delayMinutes']
  },
  {
    id: 'reactivation',
    label: 'Cliente sumido',
    when: 'Cliente que pedia e está há um tempo sem pedir.',
    why: 'Trazer de volta quem já conhece a loja custa bem menos que conquistar um cliente novo.',
    audience: 'marketing',
    variables: ['cliente', 'loja', 'cupom', 'desconto', 'validade', 'link'],
    defaultText:
      'Oi, {cliente}! Faz tempo que você não pede na {loja}. Separamos {desconto} de desconto com o cupom {cupom}, válido até {validade}: {link}',
    fields: ['days', 'coupon']
  },
  {
    id: 'second_order',
    label: 'Segundo pedido',
    when: 'Alguns dias depois do primeiro pedido do cliente.',
    why: 'Quem faz o segundo pedido tende a virar cliente fiel.',
    audience: 'marketing',
    variables: ['cliente', 'loja', 'cupom', 'desconto', 'validade', 'link'],
    defaultText:
      'Oi, {cliente}! Obrigado pelo seu primeiro pedido na {loja}. No próximo, use o cupom {cupom} e ganhe {desconto} (até {validade}): {link}',
    fields: ['days', 'coupon']
  },
  {
    id: 'review_request',
    label: 'Pedir avaliação',
    when: 'Um tempo depois de o pedido ser concluído.',
    why: 'Mais avaliações mostram o que melhorar; nota ruim chega primeiro para a loja, e não em público.',
    audience: 'service',
    variables: ['cliente', 'loja', 'pedido', 'link'],
    defaultText: 'Oi, {cliente}! Como foi o pedido #{pedido} da {loja}? Sua opinião leva 10 segundos: {link}',
    fields: ['delayMinutes']
  },
  {
    id: 'cashback_expiring',
    label: 'Cashback vencendo',
    when: 'Poucos dias antes do crédito de cashback do cliente vencer.',
    why: 'Cashback de que o cliente não lembra não traz ninguém de volta.',
    audience: 'marketing',
    variables: ['cliente', 'loja', 'saldo', 'vencimento', 'link'],
    defaultText: 'Oi, {cliente}! Você tem {saldo} de cashback na {loja}, válido até {vencimento}. Aproveite: {link}',
    fields: ['days']
  },
  {
    id: 'bad_review_alert',
    label: 'Alerta de nota ruim',
    when: 'Na hora em que um cliente avalia com nota 3 ou menor.',
    why: 'Dá tempo de resolver no particular antes de virar reclamação pública.',
    audience: 'owner',
    variables: ['cliente', 'pedido', 'nota', 'comentario'],
    defaultText: 'Atenção: {cliente} avaliou o pedido #{pedido} com nota {nota}. Comentário: {comentario}',
    fields: []
  },
  {
    id: 'daily_summary',
    label: 'Resumo do dia',
    when: 'Todo dia, no horário escolhido, para o dono.',
    why: 'Os números do dia sem precisar abrir o painel.',
    audience: 'owner',
    variables: ['loja', 'resumo'],
    defaultText: 'Resumo de hoje na {loja}: {resumo}',
    fields: ['time']
  }
];

/** As que podem rodar agora: com o cashback em pausa, ninguém recebe aviso de crédito vencendo. */
export const ACTIVE_AUTOMATIONS = AUTOMATIONS.filter((item) => !CASHBACK_PAUSED || item.id !== 'cashback_expiring');

export const automationDefinition = (kind: AutomationKind) => AUTOMATIONS.find((item) => item.id === kind)!;
const isKind = (value: unknown): value is AutomationKind => AUTOMATIONS.some((item) => item.id === value);
const isVariable = (value: unknown): value is AutomationVariable =>
  typeof value === 'string' && Object.hasOwn(AUTOMATION_VARIABLES, value);

export interface AutomationConfig {
  enabled: boolean;
  /** Texto livre (dentro das 24 horas depois da última mensagem do cliente). */
  text: string;
  /** Modelo aprovado na Meta (fora das 24 horas). Sem ele, fora da janela o envio é pulado. */
  templateName: string;
  templateLanguage: string;
  templateParams: AutomationVariable[];
  /** Espera depois do evento (carrinho abandonado, avaliação). */
  delayMinutes: number;
  /** Dias: sem pedir (cliente sumido), depois do 1º pedido (segundo pedido), antes de vencer (cashback). */
  days: number;
  /** Cupom pessoal: % de desconto (0 = sem cupom) e dias de validade. */
  couponPercent: number;
  couponDays: number;
  /** Horário do resumo do dia (HH:MM). */
  time: string;
}

export interface AutomationSettings {
  /** Mensagens para clientes só saem dentro deste horário (São Paulo). */
  sendFrom: string;
  sendUntil: string;
  /** Ofertas por cliente a cada 7 dias (somando todas as automações de oferta). */
  weeklyLimit: number;
  /** Para onde vão os avisos do dono. Sem e-mail, vale o e-mail da conta. */
  ownerEmail: string;
  /** WhatsApp do dono (opcional). Precisa ser diferente do número da loja. */
  ownerPhone: string;
  kinds: Record<AutomationKind, AutomationConfig>;
}

const DEFAULT_NUMBERS: Record<
  AutomationKind,
  Pick<AutomationConfig, 'delayMinutes' | 'days' | 'couponPercent' | 'couponDays' | 'time'>
> = {
  abandoned_cart: { delayMinutes: 45, days: 0, couponPercent: 0, couponDays: 0, time: '23:00' },
  reactivation: { delayMinutes: 0, days: 30, couponPercent: 10, couponDays: 7, time: '23:00' },
  second_order: { delayMinutes: 0, days: 7, couponPercent: 10, couponDays: 7, time: '23:00' },
  review_request: { delayMinutes: 60, days: 0, couponPercent: 0, couponDays: 0, time: '23:00' },
  cashback_expiring: { delayMinutes: 0, days: 3, couponPercent: 0, couponDays: 0, time: '23:00' },
  bad_review_alert: { delayMinutes: 0, days: 0, couponPercent: 0, couponDays: 0, time: '23:00' },
  daily_summary: { delayMinutes: 0, days: 0, couponPercent: 0, couponDays: 0, time: '23:00' }
};

/** Tudo começa desligado: a loja liga o que quiser, depois de ver o texto. */
export const defaultAutomations = (): AutomationSettings => ({
  sendFrom: '09:00',
  sendUntil: '21:00',
  weeklyLimit: 1,
  ownerEmail: '',
  ownerPhone: '',
  kinds: Object.fromEntries(
    AUTOMATIONS.map((item) => [
      item.id,
      {
        enabled: false,
        text: item.defaultText,
        templateName: '',
        templateLanguage: 'pt_BR',
        templateParams: [],
        ...DEFAULT_NUMBERS[item.id]
      }
    ])
  ) as unknown as Record<AutomationKind, AutomationConfig>
});

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const bounded = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

/** Aceita só o formato esperado; o que não veio (ou veio errado) continua como estava. */
export function sanitizeAutomations(
  value: unknown,
  previous: AutomationSettings = defaultAutomations()
): AutomationSettings {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const rawKinds =
    input.kinds && typeof input.kinds === 'object' ? (input.kinds as Record<string, Record<string, unknown>>) : {};
  const kinds = {} as Record<AutomationKind, AutomationConfig>;
  for (const definition of AUTOMATIONS) {
    const before = previous.kinds[definition.id];
    const raw = rawKinds[definition.id];
    if (!raw || typeof raw !== 'object') {
      kinds[definition.id] = before;
      continue;
    }
    const name = clip(raw.templateName, 512).toLowerCase();
    const language = clip(raw.templateLanguage, 12);
    kinds[definition.id] = {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : before.enabled,
      text: clip(raw.text, 1000) || before.text,
      templateName: /^[a-z0-9_]*$/.test(name) ? name : before.templateName,
      templateLanguage: /^[a-z]{2}(_[A-Z]{2})?$/.test(language) ? language : before.templateLanguage,
      templateParams: Array.isArray(raw.templateParams)
        ? raw.templateParams.filter(isVariable).slice(0, 8)
        : before.templateParams,
      delayMinutes: bounded(raw.delayMinutes, 15, 24 * 60, before.delayMinutes),
      days: bounded(raw.days, 1, 365, before.days),
      couponPercent: bounded(raw.couponPercent, 0, 50, before.couponPercent),
      couponDays: bounded(raw.couponDays, 1, 60, before.couponDays),
      time: typeof raw.time === 'string' && TIME.test(raw.time) ? raw.time : before.time
    };
  }
  const email = clip(input.ownerEmail, 160);
  const phone = clip(input.ownerPhone, 24);
  return {
    sendFrom: typeof input.sendFrom === 'string' && TIME.test(input.sendFrom) ? input.sendFrom : previous.sendFrom,
    sendUntil: typeof input.sendUntil === 'string' && TIME.test(input.sendUntil) ? input.sendUntil : previous.sendUntil,
    weeklyLimit: bounded(input.weeklyLimit, 1, 7, previous.weeklyLimit),
    ownerEmail:
      input.ownerEmail === undefined ? previous.ownerEmail : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    ownerPhone:
      input.ownerPhone === undefined ? previous.ownerPhone : phone.replace(/\D/g, '').length >= 10 ? phone : '',
    kinds
  };
}

/** Troca {cliente}, {cupom}… pelo valor; o que ficar sem valor some e os espaços sobrando são arrumados. */
export function renderAutomation(text: string, values: Partial<Record<AutomationVariable, string>>) {
  return text
    .replace(/\{(\w+)\}/g, (match, name: string) => (isVariable(name) ? (values[name] ?? '') : match))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,!?:])/g, '$1')
    .trim();
}

/** Parâmetros do modelo da Meta: nunca vazios, sem quebra de linha. */
export const automationTemplateValues = (
  params: AutomationVariable[],
  values: Partial<Record<AutomationVariable, string>>
) => params.map((name) => (values[name] ?? '').replace(/\s+/g, ' ').trim().slice(0, 1024) || '-');

const minuteOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Agora (São Paulo) está dentro do horário em que a loja aceita mandar mensagem para clientes? */
export function insideSendingHours(settings: Pick<AutomationSettings, 'sendFrom' | 'sendUntil'>, now = new Date()) {
  const minute = weekMinute(now) % 1440;
  const from = minuteOfDay(settings.sendFrom);
  const until = minuteOfDay(settings.sendUntil);
  return from <= until ? minute >= from && minute < until : minute >= from || minute < until;
}

/** Já passou do horário do resumo hoje (São Paulo)? */
export const pastTimeToday = (time: string, now = new Date()) => weekMinute(now) % 1440 >= minuteOfDay(time);

export const isMarketing = (kind: AutomationKind) => automationDefinition(kind).audience === 'marketing';

/** Quem vai receber e com quais dados. `key` identifica o envio: o mesmo key nunca sai duas vezes. */
export type AutomationCandidate = {
  kind: AutomationKind;
  key: string;
  phone: string;
  name: string;
  values: Partial<Record<AutomationVariable, string>>;
  /** Para o link do carrinho guardado ou da avaliação. */
  checkoutId?: string;
  orderToken?: string;
};

const DAY = 86_400_000;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dayLabel = (iso: string) => {
  const [, month, day] = saoPauloDay(iso).split('-');
  return `${day}/${month}`;
};
const validPhone = (phone: string) => {
  const to = whatsappNumber(phone);
  return to.length >= 12 && to.length <= 15;
};

/** Pedidos de cada cliente (pelo telefone), sem os cancelados e sem os do iFood (o iFood não passa o telefone real). */
export function ordersByCustomer(orders: StorefrontOrder[]) {
  const map = new Map<string, StorefrontOrder[]>();
  for (const order of orders) {
    if (order.status === 'cancelled' || order.source === 'ifood' || !validPhone(order.customerPhone)) continue;
    const key = phoneKey(order.customerPhone);
    map.set(key, [...(map.get(key) ?? []), order]);
  }
  for (const list of map.values()) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return map;
}

/** Quem deve receber cada automação de cliente agora. Não olha consentimento nem limite: isso é do servidor. */
export function automationCandidates(
  kind: AutomationKind,
  config: AutomationConfig,
  data: { orders: StorefrontOrder[]; checkouts: AbandonedCheckout[]; storeName: string },
  now = new Date()
): AutomationCandidate[] {
  const at = now.getTime();
  const customers = ordersByCustomer(data.orders);
  const base = (phone: string, name: string) => ({ cliente: firstName(name), loja: data.storeName, phone, name });
  const list: AutomationCandidate[] = [];

  if (kind === 'abandoned_cart') {
    for (const checkout of data.checkouts) {
      const updated = Date.parse(checkout.updatedAt);
      if (checkout.status !== 'open' || !validPhone(checkout.customerPhone)) continue;
      // Esperou o tempo escolhido e não passou de um dia (lembrete velho só incomoda).
      if (at - updated < config.delayMinutes * 60_000 || at - updated > DAY) continue;
      // Pediu depois de abandonar (por outro caminho)? Então não abandonou.
      const later = customers
        .get(phoneKey(checkout.customerPhone))
        ?.some((order) => Date.parse(order.createdAt) >= updated);
      if (later) continue;
      const { phone, name, ...values } = base(checkout.customerPhone, checkout.customerName);
      list.push({
        kind,
        key: `${kind}:${checkout.id}:${saoPauloDay(checkout.updatedAt)}`,
        phone,
        name,
        values,
        checkoutId: checkout.checkoutId
      });
    }
    return list;
  }

  if (kind === 'review_request') {
    for (const order of data.orders) {
      if (order.status !== 'finished' || order.review || order.source === 'ifood' || !validPhone(order.customerPhone))
        continue;
      const finished = Date.parse(order.updatedAt);
      // Depois da espera e até 6 horas depois dela (pedido de ontem não pede avaliação de madrugada).
      if (at - finished < config.delayMinutes * 60_000 || at - finished > config.delayMinutes * 60_000 + 6 * 3_600_000)
        continue;
      const { phone, name, ...values } = base(order.customerPhone, order.customerName);
      list.push({
        kind,
        key: `${kind}:${order.id}`,
        phone,
        name,
        values: { ...values, pedido: String(order.orderNumber) },
        orderToken: order.publicToken
      });
    }
    return list;
  }

  for (const [key, orders] of customers) {
    const last = orders[orders.length - 1];
    const sinceLast = at - Date.parse(last.createdAt);
    const { phone, name, ...values } = base(last.customerPhone, last.customerName);

    if (kind === 'reactivation') {
      // Entre N e N+30 dias sem pedir; depois disso o cliente é "inativo" e a mensagem chega tarde demais.
      if (orders.length < 1 || sinceLast < config.days * DAY || sinceLast > (config.days + 30) * DAY) continue;
      list.push({ kind, key: `${kind}:${key}:${last.id}`, phone, name, values });
    } else if (kind === 'second_order') {
      if (orders.length !== 1 || sinceLast < config.days * DAY || sinceLast > (config.days + 7) * DAY) continue;
      list.push({ kind, key: `${kind}:${key}`, phone, name, values });
    } else if (kind === 'cashback_expiring') {
      const { balance, nextExpiry } = cashbackBalance(orders, now);
      if (!nextExpiry || balance <= 0) continue;
      const left = Date.parse(nextExpiry.expiresAt) - at;
      if (left <= 0 || left > config.days * DAY) continue;
      list.push({
        kind,
        key: `${kind}:${key}:${nextExpiry.expiresAt}`,
        phone,
        name,
        values: { ...values, saldo: brl(balance), vencimento: dayLabel(nextExpiry.expiresAt) }
      });
    }
  }
  return list;
}

/** Dia (AAAA-MM-DD) somado de `days` dias, sem fuso: só a data muda. */
export const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];

/**
 * Números do dia (São Paulo) para o resumo do dono: pedidos, faturamento e ticket, comparação com o mesmo dia da
 * semana passada, o mais vendido, as avaliações (com as ruins em destaque), insumos acabando e quantos pedidos o
 * dia de amanhã costuma ter (média das últimas 4 semanas). Uma linha só: o modelo da Meta não aceita quebra de linha.
 */
export function dailySummary(orders: StorefrontOrder[], day: string, extras: { lowStock?: string[] } = {}) {
  const validOf = (target: string) =>
    orders.filter((order) => saoPauloDay(order.createdAt) === target && order.status !== 'cancelled');
  const ofDay = orders.filter((order) => saoPauloDay(order.createdAt) === day);
  const valid = validOf(day);
  const sum = (list: StorefrontOrder[]) =>
    Math.round(list.reduce((total, order) => total + order.total, 0) * 100) / 100;
  const revenue = sum(valid);
  const counts = new Map<string, number>();
  for (const order of valid)
    for (const item of order.items) counts.set(item.name, (counts.get(item.name) ?? 0) + item.quantity);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  const reviews = orders.filter((order) => order.review && saoPauloDay(order.review.createdAt) === day);
  const rating = reviews.length
    ? reviews.reduce((total, order) => total + order.review!.rating, 0) / reviews.length
    : 0;
  const bad = reviews.filter((order) => order.review!.rating <= 3).length;

  // Mesmo dia da semana passada: compara faturamento só quando houve venda lá.
  const lastWeek = sum(validOf(shiftDay(day, -7)));
  const change = lastWeek > 0 ? Math.round(((revenue - lastWeek) / lastWeek) * 100) : null;

  // Amanhã: média de pedidos nas últimas 4 semanas, contando só semanas em que a loja já existia no sistema.
  const firstDay = orders.reduce((first, order) => {
    const value = saoPauloDay(order.createdAt);
    return !first || value < first ? value : first;
  }, '');
  const tomorrow = shiftDay(day, 1);
  const pastWeeks = [1, 2, 3, 4]
    .map((week) => shiftDay(tomorrow, -7 * week))
    .filter((past) => firstDay && past >= firstDay);
  const expected = pastWeeks.length
    ? Math.round(pastWeeks.reduce((total, past) => total + validOf(past).length, 0) / pastWeeks.length)
    : 0;

  const low = (extras.lowStock ?? []).slice(0, 3);
  const parts = [
    `${valid.length} ${valid.length === 1 ? 'pedido' : 'pedidos'}`,
    `${brl(revenue)} vendidos`,
    change === null ? '' : `${change >= 0 ? '+' : ''}${change}% sobre ${weekdayOf(shiftDay(day, -7))} passado`,
    valid.length ? `ticket médio ${brl(revenue / valid.length)}` : '',
    ofDay.length - valid.length ? `${ofDay.length - valid.length} cancelado(s)` : '',
    top ? `mais vendido: ${top[0]} (${top[1]})` : '',
    reviews.length
      ? `nota média ${rating.toFixed(1).replace('.', ',')} em ${reviews.length} avaliação(ões)${bad ? `, ${bad} ruim(ns): vale ligar para o cliente` : ''}`
      : '',
    low.length
      ? `estoque baixo: ${low.join(', ')}${(extras.lowStock?.length ?? 0) > low.length ? ' e outros' : ''}`
      : '',
    expected ? `amanhã (${weekdayOf(tomorrow)}) costuma ter uns ${expected} pedidos` : ''
  ].filter(Boolean);
  return {
    orders: valid.length,
    revenue,
    cancelled: ofDay.length - valid.length,
    change,
    badReviews: bad,
    expectedTomorrow: expected,
    text: parts.join(' · ')
  };
}

/** Palavras que tiram o cliente das ofertas (respondidas no WhatsApp). */
export const isOptOutMessage = (text: string) =>
  /^(sair|parar|pare|stop|descadastrar|cancelar ofertas|nao quero mais|não quero mais)[.!]*$/i.test(
    text.trim().normalize('NFC')
  );

export { isKind as isAutomationKind };
