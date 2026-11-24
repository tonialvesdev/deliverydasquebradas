import { randomBytes, randomUUID } from 'node:crypto';
import type {
  AbandonedCheckout,
  Business,
  Coupon,
  StorefrontOrder,
  StorefrontSettings,
  User,
  WhatsAppMessage
} from '../../src/types';
import {
  ACTIVE_AUTOMATIONS,
  AUTOMATIONS,
  automationCandidates,
  automationDefinition,
  automationTemplateValues,
  dailySummary,
  defaultAutomations,
  insideSendingHours,
  isMarketing,
  pastTimeToday,
  renderAutomation,
  sanitizeAutomations,
  type AutomationCandidate,
  type AutomationConfig,
  type AutomationKind,
  type AutomationSettings,
  type AutomationVariable
} from '../../src/utils/automacoes';
import { phoneKey, whatsappNumber } from '../../src/utils/crm';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { isLowStock, type Ingredient } from '../../src/utils/estoque';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { businessFeatures } from './access';
import { emailConfigured, sendEmail } from './email';
import { reportServerError } from './errorReports';
import { publishLiveEvent } from './liveEvents';
import { INGREDIENTS } from './stock';
import { contactKey, ordersAskedForReview, windowOpen } from './orderNotices';
import { getConnectionForBusiness, OUTSIDE_WINDOW_CODE, sendWhatsAppTemplate, sendWhatsAppText } from './whatsapp';

/**
 * Automações do CRM (regras em src/utils/automacoes.ts). Um verificador roda a cada minuto e, para cada loja que
 * ligou alguma automação, manda o que estiver na hora. Cada envio é reservado antes de sair (o mesmo cliente nunca
 * recebe a mesma mensagem duas vezes, nem com dois servidores ou depois de reiniciar), respeita o horário da loja,
 * o limite semanal de ofertas, o consentimento ("quero receber ofertas") e o "SAIR" do cliente.
 * Pedidos feitos até 7 dias depois de uma mensagem contam como resultado daquela automação.
 */

const SETTINGS = 'crm-automation-settings';
const LOG = 'automation-sends';
const OPT_OUTS = 'automation-optouts';
const DAY = 86_400_000;
const SENDING_TIMEOUT_MS = 10 * 60_000;
const LOG_DAYS = 120;
const LOG_MAX_PER_BUSINESS = 3000;
/** Por loja, a cada verificação: uma loja grande não manda centenas de mensagens de uma vez. */
const MAX_SENDS_PER_RUN = 25;
const ATTRIBUTION_DAYS = 7;
const MAX_ATTEMPTS = 3;

export type StoredAutomations = AutomationSettings & {
  id: string;
  businessId: string;
  /** Endereço público do sistema (para os links), quando não há PUBLIC_APP_URL. */
  origin?: string;
  updatedAt: string;
};

export type AutomationSend = {
  id: string;
  businessId: string;
  kind: AutomationKind;
  /** Telefone comparável (sem 55); vazio nos avisos do dono. */
  phone: string;
  name: string;
  status: 'sending' | 'sent' | 'failed' | 'skipped';
  mode?: 'text' | 'template' | 'email';
  error?: string;
  attempts: number;
  couponCode?: string;
  at: string;
  convertedOrderId?: string;
  convertedOrderNumber?: number;
  convertedAt?: string;
  revenue?: number;
};

type OptOut = { id: string; businessId: string; phone: string; at: string };

/** Envio de verdade; os testes trocam por versões falsas. */
export type AutomationSenders = {
  text: typeof sendWhatsAppText;
  template: typeof sendWhatsAppTemplate;
  email: typeof sendEmail;
  emailReady: () => boolean;
};
const realSenders: AutomationSenders = {
  text: sendWhatsAppText,
  template: sendWhatsAppTemplate,
  email: sendEmail,
  emailReady: emailConfigured
};

/* ---------- configuração ---------- */

export async function automationSettingsFor(businessId: string): Promise<StoredAutomations> {
  const [saved] = await readCollectionBy<StoredAutomations>(SETTINGS, 'businessId', businessId);
  // O que foi salvo antes de existir uma automação nova ganha o padrão dela.
  return saved
    ? { ...saved, ...sanitizeAutomations(saved, defaultAutomations()) }
    : { ...defaultAutomations(), id: businessId, businessId, updatedAt: '' };
}

export async function saveAutomationSettings(businessId: string, value: unknown, origin?: string) {
  const current = await automationSettingsFor(businessId);
  const next: StoredAutomations = {
    ...current,
    ...sanitizeAutomations(value, current),
    origin: origin || current.origin,
    updatedAt: new Date().toISOString()
  };
  await mutateCollection<StoredAutomations, true>(SETTINGS, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), next],
    result: true
  }));
  return next;
}

/* ---------- registro (reserva, conclusão, resultados) ---------- */

/** Reserva o envio. Devolve false se já saiu, está saindo, foi pulado de vez ou falhou vezes demais. */
async function claim(entry: AutomationSend, now: number) {
  const claimed = await mutateCollection<AutomationSend, AutomationSend | null>(LOG, (items) => {
    const existing = items.find((item) => item.id === entry.id);
    if (existing) {
      const busy = existing.status === 'sending' && now - Date.parse(existing.at) < SENDING_TIMEOUT_MS;
      const done = existing.status === 'sent' || existing.status === 'skipped';
      const givenUp = existing.status === 'failed' && existing.attempts >= MAX_ATTEMPTS;
      if (busy || done || givenUp) return { items, result: null };
    }
    const reserved = { ...entry, attempts: (existing?.attempts ?? 0) + 1 };
    const limit = now - LOG_DAYS * DAY;
    let next = [...items.filter((item) => item.id !== entry.id && Date.parse(item.at) >= limit), reserved];
    const own = next.filter((item) => item.businessId === entry.businessId).length;
    if (own > LOG_MAX_PER_BUSINESS) {
      let excess = own - LOG_MAX_PER_BUSINESS;
      next = next.filter((item) => item.businessId !== entry.businessId || excess-- <= 0);
    }
    return { items: next, result: reserved };
  });
  return claimed ?? null;
}

const finish = (id: string, change: Partial<AutomationSend> & Pick<AutomationSend, 'status'>) =>
  mutateCollection<AutomationSend, true>(LOG, (items) => ({
    items: items.map((item) => (item.id === id ? { ...item, ...change, at: new Date().toISOString() } : item)),
    result: true
  }));

export async function automationLog(businessId: string) {
  return (await readCollectionBy<AutomationSend>(LOG, 'businessId', businessId)).sort((a, b) =>
    b.at.localeCompare(a.at)
  );
}

/** Enviados, pedidos que vieram depois e quanto venderam, por automação, nos últimos `days` dias. */
export async function automationStats(businessId: string, days = 30, now = Date.now()) {
  const since = now - days * DAY;
  const log = (await automationLog(businessId)).filter((item) => Date.parse(item.at) >= since);
  return Object.fromEntries(
    AUTOMATIONS.map((definition) => {
      const own = log.filter((item) => item.kind === definition.id);
      const converted = own.filter((item) => item.convertedOrderId);
      return [
        definition.id,
        {
          sent: own.filter((item) => item.status === 'sent').length,
          failed: own.filter((item) => item.status === 'failed').length,
          skipped: own.filter((item) => item.status === 'skipped').length,
          orders: converted.length,
          revenue: Math.round(converted.reduce((sum, item) => sum + (item.revenue ?? 0), 0) * 100) / 100
        }
      ];
    })
  ) as Record<AutomationKind, { sent: number; failed: number; skipped: number; orders: number; revenue: number }>;
}

/**
 * Pedido novo: se veio até 7 dias depois de uma mensagem automática para o mesmo cliente, conta como resultado
 * dela (a que trouxe o cupom usado ou, sem cupom, a mais recente). Cada mensagem conta um pedido só.
 */
export async function attributeOrder(order: StorefrontOrder) {
  if (order.status === 'cancelled' || !order.customerPhone) return;
  const phone = phoneKey(order.customerPhone);
  const created = Date.parse(order.createdAt);
  await mutateCollection<AutomationSend, true>(LOG, (items) => {
    const eligible = items.filter(
      (item) =>
        item.businessId === order.businessId &&
        item.phone === phone &&
        item.status === 'sent' &&
        !item.convertedOrderId &&
        automationDefinition(item.kind).audience !== 'owner' &&
        Date.parse(item.at) <= created + 60_000 &&
        created - Date.parse(item.at) <= ATTRIBUTION_DAYS * DAY
    );
    if (!eligible.length || items.some((item) => item.convertedOrderId === order.id)) return null;
    const chosen =
      eligible.find((item) => item.couponCode && item.couponCode === order.couponCode) ??
      eligible.sort((a, b) => b.at.localeCompare(a.at))[0];
    return {
      items: items.map((item) =>
        item.id === chosen.id
          ? {
              ...item,
              convertedOrderId: order.id,
              convertedOrderNumber: order.orderNumber,
              convertedAt: order.createdAt,
              revenue: order.total
            }
          : item
      ),
      result: true
    };
  });
}

/* ---------- consentimento ---------- */

export async function recordOptOut(businessId: string, phone: string, now = new Date()) {
  const key = phoneKey(phone);
  await mutateCollection<OptOut, true>(OPT_OUTS, (items) => ({
    items: [
      ...items.filter((item) => item.id !== `${businessId}:${key}`),
      { id: `${businessId}:${key}`, businessId, phone: key, at: now.toISOString() }
    ],
    result: true
  }));
}

/**
 * Pode receber? Quem respondeu "SAIR" não recebe nada (os avisos do próprio pedido continuam, por outro caminho),
 * a não ser que depois marque de novo "quero receber ofertas" num pedido. Oferta só com esse consentimento.
 */
function allowed(kind: AutomationKind, phone: string, orders: StorefrontOrder[], optOuts: Map<string, number>) {
  const optedOutAt = optOuts.get(phone) ?? -Infinity;
  const consents = orders
    .filter((order) => order.marketingOptIn && phoneKey(order.customerPhone) === phone)
    .map((order) => Date.parse(order.createdAt));
  const lastConsent = consents.length ? Math.max(...consents) : -Infinity;
  if (isMarketing(kind)) return lastConsent > optedOutAt;
  return optedOutAt === -Infinity || lastConsent > optedOutAt;
}

/* ---------- envio ---------- */

function originFor(settings: StoredAutomations) {
  return (
    process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    process.env.VITE_PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    settings.origin ||
    ''
  );
}

async function storeSlug(business: Business) {
  const [saved] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id);
  if (saved?.slug) return saved.slug;
  // Import tardio: storefront.ts também usa este arquivo (evita o ciclo na carga).
  return (await import('../routes/storefront')).publicSlug(business);
}

/** Cupom pessoal: uso único, um por cliente, com validade. */
async function createCoupon(businessId: string, kind: AutomationKind, config: AutomationConfig, now: Date) {
  const prefix = kind === 'reactivation' ? 'VOLTA' : 'MAIS';
  const expiresOn = saoPauloDay(new Date(now.getTime() + config.couponDays * DAY));
  return mutateCollection<Coupon, Coupon>('coupons', (items) => {
    let code = '';
    do code = prefix + randomBytes(4).toString('hex').slice(0, 5).toUpperCase();
    while (items.some((item) => item.businessId === businessId && item.code === code));
    const coupon: Coupon = {
      id: randomUUID(),
      businessId,
      code,
      kind: 'percent',
      value: config.couponPercent,
      minimumOrder: 0,
      maxUses: 1,
      onePerCustomer: true,
      active: true,
      expiresOn,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    return { items: [...items, coupon], result: coupon };
  });
}

/** Manda pelo WhatsApp: texto dentro das 24 horas, modelo aprovado fora delas, pulado sem modelo. */
async function deliverWhatsApp(
  businessId: string,
  to: string,
  config: AutomationConfig,
  values: Partial<Record<AutomationVariable, string>>,
  senders: AutomationSenders,
  now: number
): Promise<{ mode: 'text' | 'template'; text: string } | { skipped: string }> {
  const text = renderAutomation(config.text, values);
  const sendTemplate = () =>
    senders.template(businessId, to, {
      name: config.templateName,
      language: config.templateLanguage,
      parameters: automationTemplateValues(config.templateParams, values)
    });
  let mode: 'text' | 'template' = 'text';
  let providerId: string;
  if (await windowOpen(businessId, to, now)) {
    try {
      providerId = await senders.text(businessId, to, text);
    } catch (error) {
      if ((error as { code?: number }).code !== OUTSIDE_WINDOW_CODE || !config.templateName) throw error;
      mode = 'template';
      providerId = await sendTemplate();
    }
  } else if (config.templateName) {
    mode = 'template';
    providerId = await sendTemplate();
  } else return { skipped: 'Fora da janela de 24 horas e sem modelo aprovado configurado.' };
  const message: WhatsAppMessage = {
    id: randomUUID(),
    businessId,
    providerId,
    direction: 'outgoing',
    from: 'business',
    to,
    text: mode === 'text' ? text : `[Modelo ${config.templateName}] ${text}`,
    status: 'sent',
    createdAt: new Date().toISOString()
  };
  await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
    items: [...items, message],
    result: true
  }));
  return { mode, text };
}

async function sendToCustomer(
  business: Business,
  settings: StoredAutomations,
  candidate: AutomationCandidate,
  senders: AutomationSenders,
  now: Date
) {
  const config = settings.kinds[candidate.kind];
  const reserved = await claim(
    {
      id: candidate.key,
      businessId: business.id,
      kind: candidate.kind,
      phone: phoneKey(candidate.phone),
      name: candidate.name,
      status: 'sending',
      attempts: 0,
      at: now.toISOString()
    },
    now.getTime()
  );
  if (!reserved) return false;
  try {
    const origin = originFor(settings);
    const slug = await storeSlug(business);
    const values = { ...candidate.values };
    values.link = !origin
      ? ''
      : candidate.orderToken
        ? `${origin}/pedido/status/${candidate.orderToken}`
        : `${origin}/pedido/${slug}${candidate.checkoutId ? `?carrinho=${encodeURIComponent(candidate.checkoutId)}` : ''}`;
    let couponCode = reserved.couponCode;
    if ((candidate.kind === 'reactivation' || candidate.kind === 'second_order') && config.couponPercent > 0) {
      couponCode ??= (await createCoupon(business.id, candidate.kind, config, now))?.code;
      const coupon = (await readCollectionBy<Coupon>('coupons', 'businessId', business.id)).find(
        (item) => item.code === couponCode
      );
      values.cupom = couponCode ?? '';
      values.desconto = `${config.couponPercent}%`;
      values.validade = coupon?.expiresOn ? coupon.expiresOn.split('-').reverse().slice(0, 2).join('/') : '';
    }
    const result = await deliverWhatsApp(
      business.id,
      whatsappNumber(candidate.phone),
      config,
      values,
      senders,
      now.getTime()
    );
    if ('skipped' in result) {
      await finish(reserved.id, { status: 'skipped', error: result.skipped, couponCode });
      return false;
    }
    await finish(reserved.id, { status: 'sent', mode: result.mode, error: undefined, couponCode });
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Não foi possível enviar pelo WhatsApp.';
    await finish(reserved.id, { status: 'failed', error: reason.slice(0, 300) }).catch(() => undefined);
    return false;
  }
}

/** Aviso para o dono: e-mail (se o servidor tiver e-mail configurado) e WhatsApp do dono (se cadastrado). */
async function sendToOwner(
  business: Business,
  settings: StoredAutomations,
  kind: AutomationKind,
  key: string,
  values: Partial<Record<AutomationVariable, string>>,
  senders: AutomationSenders,
  now: Date
) {
  const reserved = await claim(
    {
      id: key,
      businessId: business.id,
      kind,
      phone: '',
      name: 'Dono',
      status: 'sending',
      attempts: 0,
      at: now.toISOString()
    },
    now.getTime()
  );
  if (!reserved) return false;
  const config = settings.kinds[kind];
  const text = renderAutomation(config.text, values);
  const errors: string[] = [];
  let mode: AutomationSend['mode'];
  try {
    const owner = (await readCollection<User>('users')).find((user) => user.id === business.userId);
    const email = settings.ownerEmail || owner?.email || '';
    if (email && senders.emailReady()) {
      try {
        const subject = `[${business.name}] ${automationDefinition(kind).label}`;
        await senders.email({
          to: email,
          subject,
          text,
          html: `<p>${text.replace(/[<>&]/g, (c) => `&#${c.charCodeAt(0)};`)}</p>`
        });
        mode = 'email';
      } catch (error) {
        errors.push(`e-mail: ${(error as Error).message}`);
      }
    }
    const ownerPhone = whatsappNumber(settings.ownerPhone);
    if (ownerPhone && (await getConnectionForBusiness(business.id))) {
      try {
        const result = await deliverWhatsApp(business.id, ownerPhone, config, values, senders, now.getTime());
        if ('skipped' in result) errors.push(`WhatsApp: ${result.skipped}`);
        else mode ??= result.mode;
      } catch (error) {
        errors.push(`WhatsApp: ${(error as Error).message}`);
      }
    }
    if (!mode)
      await finish(reserved.id, {
        status: errors.length ? 'failed' : 'skipped',
        error: errors.join(' · ') || 'Sem e-mail configurado no servidor e sem WhatsApp do dono cadastrado.'
      });
    else await finish(reserved.id, { status: 'sent', mode, error: errors.join(' · ') || undefined });
    return Boolean(mode);
  } catch (error) {
    await finish(reserved.id, { status: 'failed', error: (error as Error).message.slice(0, 300) }).catch(
      () => undefined
    );
    return false;
  }
}

/* ---------- verificação periódica ---------- */

const CUSTOMER_KINDS: AutomationKind[] = [
  'abandoned_cart',
  'review_request',
  'reactivation',
  'second_order',
  'cashback_expiring'
];

/** Uma volta para uma loja: manda o que estiver na hora. Devolve quantas mensagens saíram. */
export async function runAutomationsFor(
  businessId: string,
  now = new Date(),
  senders: AutomationSenders = realSenders
) {
  const settings = await automationSettingsFor(businessId);
  const enabled = ACTIVE_AUTOMATIONS.filter((item) => settings.kinds[item.id].enabled).map((item) => item.id);
  if (!enabled.length) return 0;
  const business = (await readCollection<Business>('businesses')).find((item) => item.id === businessId);
  if (!business || !(await businessFeatures(businessId)).includes('crm')) return 0;
  const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId);
  let sent = 0;

  // Resumo do dia: uma vez por dia, depois do horário escolhido.
  if (enabled.includes('daily_summary') && pastTimeToday(settings.kinds.daily_summary.time, now)) {
    const day = saoPauloDay(now);
    // Insumos no estoque mínimo entram no resumo: dá tempo de comprar antes de faltar.
    const lowStock = (await readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', businessId))
      .filter(isLowStock)
      .map((ingredient) => ingredient.name);
    const summary = dailySummary(orders, day, { lowStock });
    if (
      await sendToOwner(
        business,
        settings,
        'daily_summary',
        `daily_summary:${businessId}:${day}`,
        { loja: business.name, resumo: summary.text },
        senders,
        now
      )
    )
      sent++;
  }

  const customerKinds = CUSTOMER_KINDS.filter((kind) => enabled.includes(kind));
  if (!customerKinds.length || !insideSendingHours(settings, now) || !(await getConnectionForBusiness(businessId)))
    return sent;
  const checkouts = await readCollectionBy<AbandonedCheckout>('abandoned-checkouts', 'businessId', businessId);
  const optOuts = new Map(
    (await readCollectionBy<OptOut>(OPT_OUTS, 'businessId', businessId)).map((item) => [
      item.phone,
      Date.parse(item.at)
    ])
  );
  const log = await automationLog(businessId);
  const done = new Set(
    log.filter((item) => item.status === 'sent' || item.status === 'skipped').map((item) => item.id)
  );
  // Ofertas já enviadas a cada cliente nos últimos 7 dias (o limite vale para todas as automações de oferta juntas).
  const offers = new Map<string, number>();
  for (const item of log)
    if (item.status === 'sent' && isMarketing(item.kind) && now.getTime() - Date.parse(item.at) < 7 * DAY)
      offers.set(item.phone, (offers.get(item.phone) ?? 0) + 1);

  // Quem já recebeu o pedido de avaliação junto com o "Pedido entregue" não recebe de novo.
  const askedForReview = customerKinds.includes('review_request') ? await ordersAskedForReview(businessId) : null;
  for (const kind of customerKinds) {
    const candidates = automationCandidates(
      kind,
      settings.kinds[kind],
      {
        orders: askedForReview && kind === 'review_request' ? orders.filter((o) => !askedForReview.has(o.id)) : orders,
        checkouts,
        storeName: business.name
      },
      now
    );
    for (const candidate of candidates) {
      if (sent >= MAX_SENDS_PER_RUN) return sent;
      const phone = phoneKey(candidate.phone);
      if (done.has(candidate.key) || !allowed(kind, phone, orders, optOuts)) continue;
      if (isMarketing(kind) && (offers.get(phone) ?? 0) >= settings.weeklyLimit) continue;
      if (await sendToCustomer(business, settings, candidate, senders, now)) {
        sent++;
        if (isMarketing(kind)) offers.set(phone, (offers.get(phone) ?? 0) + 1);
      }
    }
  }
  if (sent) publishLiveEvent(businessId, 'whatsapp');
  return sent;
}

/** Nota 3 ou menor: avisa o dono na hora (se a loja ligou o alerta). */
export async function notifyBadReview(
  order: StorefrontOrder,
  now = new Date(),
  senders: AutomationSenders = realSenders
) {
  if (!order.review || order.review.rating > 3) return false;
  const settings = await automationSettingsFor(order.businessId);
  if (!settings.kinds.bad_review_alert.enabled) return false;
  const business = (await readCollection<Business>('businesses')).find((item) => item.id === order.businessId);
  if (!business || !(await businessFeatures(business.id)).includes('crm')) return false;
  return sendToOwner(
    business,
    settings,
    'bad_review_alert',
    `bad_review_alert:${order.id}`,
    {
      cliente: order.customerName,
      pedido: String(order.orderNumber),
      nota: `${order.review.rating}/5`,
      comentario: order.review.comment?.trim() || '(sem comentário)'
    },
    senders,
    now
  );
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

/** Liga a verificação a cada minuto (desliga com AUTOMATIONS=0). */
export function startAutomationWorker() {
  if (process.env.AUTOMATIONS?.trim() === '0' || timer) return false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const all = await readCollection<StoredAutomations>(SETTINGS);
      for (const item of all) {
        if (!AUTOMATIONS.some((definition) => item.kinds?.[definition.id]?.enabled)) continue;
        await runAutomationsFor(item.businessId).catch((error) =>
          reportServerError(error, `automações da loja ${item.businessId}`)
        );
      }
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), 60_000);
  timer.unref();
  return true;
}

/** Contato que respondeu "SAIR": fica fora das automações e recebe a confirmação. */
export async function handleOptOut(businessId: string, from: string, storeName: string) {
  await recordOptOut(businessId, from);
  await sendWhatsAppText(
    businessId,
    whatsappNumber(from),
    `Pronto! Você não vai mais receber ofertas da ${storeName} por aqui. Os avisos dos seus pedidos continuam.`
  ).catch(() => undefined);
}

export { contactKey };
