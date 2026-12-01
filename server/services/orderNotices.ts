import { randomUUID } from 'node:crypto';
import type { Business, StorefrontOrder, StorefrontOrderStatus, WhatsAppMessage } from '../../src/types';
import { cancelReasonLabel } from '../../src/utils/cancelamento';
import {
  conclusionPhrase,
  customerOrderNumber,
  courierContact,
  courierPhrase,
  defaultNotices,
  forecastPhrase,
  noticesOnByDefault,
  noticeStepFor,
  orderSummary,
  renderNotice,
  reviewPhrase,
  sanitizeNotices,
  templateValues,
  type NoticeSettings,
  type NoticeStep,
  type NoticeVariable
} from '../../src/utils/avisos';
import { phoneKey, whatsappNumber } from '../../src/utils/crm';
import { findOne, mutateCollection, readCollectionBy } from '../database/repository';
import { publishLiveEvent } from './liveEvents';
import { estimateFor } from './prazo';
import type { StorefrontSettings } from '../../src/types';
import {
  getConnectionForBusiness,
  OUTSIDE_WINDOW_CODE,
  semJanelaDe24Horas,
  sendWhatsAppTemplate,
  sendWhatsAppText
} from './whatsapp';

/**
 * Avisos de status do pedido no WhatsApp para o cliente final. Sai pela conexão oficial (Cloud API) da loja:
 * texto livre dentro das 24 horas depois da última mensagem do cliente, modelo aprovado fora delas.
 * Nunca atrapalha a mudança de status: quem chama dispara e segue, e falhas ficam registradas aqui.
 */

const SETTINGS = 'status-notice-settings';
const LOG = 'status-notices';

export const WINDOW_MS = 24 * 3_600_000;
/** Um envio "em andamento" há mais que isso é considerado perdido (servidor reiniciou) e pode ser refeito. */
const SENDING_TIMEOUT_MS = 10 * 60_000;
const LOG_MAX_PER_BUSINESS = 500;
const LOG_DAYS = 60;

export type StoredNotices = NoticeSettings & {
  id: string;
  businessId: string;
  /** Endereço público do sistema, para o link de acompanhamento quando não há PUBLIC_APP_URL. */ origin?: string;
  updatedAt: string;
};
export type NoticeLog = {
  id: string;
  businessId: string;
  orderId: string;
  orderNumber: number;
  step: NoticeStep;
  mode?: 'text' | 'template';
  status: 'sending' | 'sent' | 'failed' | 'skipped';
  error?: string;
  /** A mensagem de conclusão já pediu a avaliação: a automação "Pedir avaliação" não pede de novo. */
  reviewAsked?: boolean;
  at: string;
};
export type NoticeOutcome =
  | 'sent'
  | 'unchanged'
  | 'no-step'
  | 'disabled'
  | 'no-phone'
  | 'whatsapp-off'
  | 'stale'
  | 'duplicate'
  | 'skipped'
  | 'failed';

export async function noticeSettingsFor(businessId: string): Promise<StoredNotices> {
  const [saved] = await readCollectionBy<StoredNotices>(SETTINGS, 'businessId', businessId);
  // O que foi salvo antes de existir uma etapa nova ganha o padrão dela.
  if (saved) return { ...saved, ...sanitizeNotices(saved, defaultNotices()) };
  // Loja nova começa com os avisos ligados; as antigas que nunca salvaram continuam desligadas.
  const business = await findOne<Business>('businesses', businessId);
  return { ...defaultNotices(noticesOnByDefault(business?.createdAt)), id: businessId, businessId, updatedAt: '' };
}

export async function saveNoticeSettings(businessId: string, value: unknown, origin?: string) {
  const current = await noticeSettingsFor(businessId);
  const next: StoredNotices = {
    ...current,
    ...sanitizeNotices(value, current),
    origin: origin || current.origin,
    updatedAt: new Date().toISOString()
  };
  await mutateCollection<StoredNotices, true>(SETTINGS, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), next],
    result: true
  }));
  return next;
}

/** Pedidos cuja mensagem de conclusão já levou o pedido de avaliação. */
export async function ordersAskedForReview(businessId: string) {
  return new Set(
    (await readCollectionBy<NoticeLog>(LOG, 'businessId', businessId))
      .filter((item) => item.status === 'sent' && item.reviewAsked)
      .map((item) => item.orderId)
  );
}

export async function recentNotices(businessId: string, limit = 20) {
  return (await readCollectionBy<NoticeLog>(LOG, 'businessId', businessId))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

/** Número comparável: sem o 55 e sem o 9 extra dos celulares (a Meta ainda entrega alguns números do Brasil sem ele). */
export function contactKey(phone: string) {
  const key = phoneKey(phone);
  return key.length === 11 && key[2] === '9' ? key.slice(0, 2) + key.slice(3) : key;
}

/** Última mensagem que o cliente mandou para a loja, se estiver dentro das 24 horas. */
export async function windowOpen(businessId: string, to: string, now: number) {
  // Pelo WhatsApp Web não existe a janela de 24 horas: a mensagem sai como texto.
  if (await semJanelaDe24Horas(businessId)) return true;
  const key = contactKey(to);
  const messages = await readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', businessId);
  return messages.some(
    (message) =>
      message.direction === 'incoming' &&
      contactKey(message.from) === key &&
      now - Date.parse(message.createdAt) < WINDOW_MS &&
      now >= Date.parse(message.createdAt) - 60_000
  );
}

/** Reserva o envio daquela etapa daquele pedido. Devolve false se já foi enviado (ou está sendo). */
async function claim(entry: NoticeLog, now: number) {
  const claimed = await mutateCollection<NoticeLog, boolean>(LOG, (items) => {
    const existing = items.find((item) => item.id === entry.id);
    if (
      existing &&
      (existing.status === 'sent' ||
        (existing.status === 'sending' && now - Date.parse(existing.at) < SENDING_TIMEOUT_MS))
    )
      return { items, result: false };
    const limit = now - LOG_DAYS * 86_400_000;
    let next = [...items.filter((item) => item.id !== entry.id && Date.parse(item.at) >= limit), entry];
    const own = next.filter((item) => item.businessId === entry.businessId).length;
    if (own > LOG_MAX_PER_BUSINESS) {
      let excess = own - LOG_MAX_PER_BUSINESS;
      next = next.filter((item) => item.businessId !== entry.businessId || excess-- <= 0);
    }
    return { items: next, result: true };
  });
  return claimed === true;
}

const finish = (entry: NoticeLog, change: Pick<NoticeLog, 'status'> & Partial<NoticeLog>) =>
  mutateCollection<NoticeLog, true>(LOG, (items) => ({
    items: items.map((item) => (item.id === entry.id ? { ...item, ...change, at: new Date().toISOString() } : item)),
    result: true
  }));

/** Minutos previstos para o pedido (prazo pela fila da cozinha, se ligado; senão, o prazo fixo). */
async function forecastFor(businessId: string, order: StorefrontOrder) {
  if (order.scheduledFor) return 0;
  const [settings] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', businessId);
  if (!settings) return 0;
  const estimate = await estimateFor(businessId, settings);
  return order.fulfillment === 'pickup' ? estimate.pickup : estimate.delivery;
}

export async function saveOutgoing(businessId: string, to: string, providerId: string, text: string) {
  const message: WhatsAppMessage = {
    id: randomUUID(),
    businessId,
    providerId,
    direction: 'outgoing',
    from: 'business',
    to,
    text,
    status: 'sent',
    createdAt: new Date().toISOString()
  };
  await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
    items: [...items, message],
    result: true
  }));
  publishLiveEvent(businessId, 'whatsapp');
}

/**
 * Entregador escolhido (ou trocado): o cliente recebe "Quem fará a entrega do seu pedido é o entregador X". Vai em
 * qualquer etapa antes de concluir, uma vez por entregador. Não repete quando o aviso de saída já levou o nome
 * (entregador escolhido antes da saída). Precisa do aviso de saída ligado e, na conexão oficial, da janela de 24 h
 * (fora dela a Meta exige modelo, e um modelo só para isso não compensa); pelo WhatsApp Web não há janela.
 */
export async function notifyCourierAssigned(business: Business, order: StorefrontOrder, now = Date.now()) {
  if (
    order.fulfillment !== 'delivery' ||
    !order.courierName ||
    order.status === 'finished' ||
    order.status === 'cancelled'
  )
    return 'no-step';
  const settings = await noticeSettingsFor(business.id);
  if (!settings.steps.out_for_delivery.enabled) return 'disabled';
  // O aviso de saída já levou o nome (o entregador foi escolhido antes da saída): nada a acrescentar.
  const [departure] = (await readCollectionBy<NoticeLog>(LOG, 'businessId', business.id)).filter(
    (item) => item.id === `${order.id}:out_for_delivery`
  );
  if (departure?.status === 'sent' && Date.parse(departure.at) >= Date.parse(order.courierAssignedAt ?? ''))
    return 'unchanged';
  const to = whatsappNumber(order.customerPhone);
  if (!to || to.length < 12 || to.length > 15) return 'no-phone';
  if (!(await getConnectionForBusiness(business.id))) return 'whatsapp-off';
  if (!(await semJanelaDe24Horas(business.id)) && !(await windowOpen(business.id, to, now))) return 'skipped';
  const entry: NoticeLog = {
    // Um aviso por escolha de entregador: trocar avisa de novo com o nome novo, e voltar ao anterior (A → B → A)
    // também avisa, porque é outra escolha (outro horário). "Mandar de novo" mantém a escolha e não repete.
    id: `${order.id}:courier:${order.courierId ?? order.courierName.trim().toLocaleLowerCase('pt-BR')}:${order.courierAssignedAt ?? ''}`,
    businessId: business.id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    step: 'out_for_delivery',
    mode: 'text',
    status: 'sending',
    at: new Date(now).toISOString()
  };
  if (!(await claim(entry, now))) return 'duplicate';
  const first = order.courierName.trim().split(/\s+/)[0];
  const contact = courierContact(order.courierPhone);
  const text = `Quem fará a entrega do seu pedido #${customerOrderNumber(order)} é o entregador ${first}. 🛵${
    contact ? `\nContato do entregador: ${contact}` : ''
  }`;
  try {
    await saveOutgoing(business.id, to, await sendWhatsAppText(business.id, to, text), text);
    await finish(entry, { status: 'sent' });
    return 'sent';
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Não foi possível enviar pelo WhatsApp.';
    await finish(entry, { status: 'failed', error: reason.slice(0, 300) }).catch(() => undefined);
    return 'failed';
  }
}

/**
 * Avisa o cliente da nova etapa do pedido. Só envia uma vez por pedido e etapa, só se a etapa estiver ligada,
 * o pedido tiver telefone válido e a loja tiver o WhatsApp conectado. Devolve o que aconteceu (para testes e registro).
 */
export async function notifyOrderStatus(
  business: Business,
  order: StorefrontOrder,
  previousStatus?: StorefrontOrderStatus,
  now = Date.now()
): Promise<NoticeOutcome> {
  if (previousStatus === order.status) return 'unchanged';
  const step = noticeStepFor(order);
  if (!step) return 'no-step';
  const settings = await noticeSettingsFor(business.id);
  const config = settings.steps[step];
  if (!config.enabled) return 'disabled';
  const to = whatsappNumber(order.customerPhone);
  if (!to || to.length < 12 || to.length > 15) return 'no-phone';
  if (!(await getConnectionForBusiness(business.id))) return 'whatsapp-off';
  // Pedido lançado no PDV sem internet e só sincronizado agora: o cliente já foi atendido há tempos.
  if (order.externalId?.startsWith('offline:') && now - Date.parse(order.createdAt) > 2 * 3_600_000) return 'stale';

  const entry: NoticeLog = {
    id: `${order.id}:${step}`,
    businessId: business.id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    step,
    status: 'sending',
    at: new Date(now).toISOString()
  };
  if (!(await claim(entry, now))) return 'duplicate';

  const origin =
    process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    process.env.VITE_PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    settings.origin ||
    '';
  const link = origin ? `${origin}/pedido/status/${order.publicToken}` : '';
  const values: Record<NoticeVariable, string> = {
    cliente: order.customerName.trim().split(/\s+/)[0] || order.customerName,
    pedido: String(customerOrderNumber(order)),
    loja: business.name,
    link,
    total: order.totalPending ? '' : order.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
    motivo: order.cancelReason ? cancelReasonLabel(order.cancelReason) : '',
    entregador: order.fulfillment === 'delivery' ? courierPhrase(order.courierName, order.courierPhone) : '',
    previsao: step === 'accepted' ? forecastPhrase(await forecastFor(business.id, order)) : '',
    resumo: orderSummary(order),
    conclusao: conclusionPhrase(order.fulfillment),
    avaliacao: step === 'finished' && !order.review && order.source !== 'ifood' ? reviewPhrase(link) : ''
  };
  const reviewAsked = Boolean(values.avaliacao) && config.text.includes('{avaliacao}');
  const text = renderNotice(config.text, values);
  const hasTemplate = Boolean(config.templateName);
  const sendTemplate = () =>
    sendWhatsAppTemplate(business.id, to, {
      name: config.templateName,
      language: config.templateLanguage,
      parameters: templateValues(config.templateParams, values)
    });

  try {
    let mode: 'text' | 'template' = 'text';
    let providerId: string;
    if (await windowOpen(business.id, to, now)) {
      try {
        providerId = await sendWhatsAppText(business.id, to, text);
      } catch (error) {
        // A janela de 24 h é decidida pela Meta: se ela já fechou, o modelo é o caminho.
        if ((error as { code?: number }).code !== OUTSIDE_WINDOW_CODE || !hasTemplate) throw error;
        mode = 'template';
        providerId = await sendTemplate();
      }
    } else if (hasTemplate) {
      mode = 'template';
      providerId = await sendTemplate();
    } else {
      await finish(entry, {
        status: 'skipped',
        error: 'Fora da janela de 24 horas e sem modelo aprovado configurado para esta etapa.'
      });
      return 'skipped';
    }
    const sentAt = new Date().toISOString();
    const message: WhatsAppMessage = {
      id: randomUUID(),
      businessId: business.id,
      providerId,
      direction: 'outgoing',
      from: 'business',
      to,
      text: mode === 'text' ? text : `[Modelo ${config.templateName}] ${text}`,
      status: 'sent',
      createdAt: sentAt
    };
    await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
      items: [...items, message],
      result: true
    }));
    await finish(entry, { status: 'sent', mode, error: undefined, reviewAsked: reviewAsked || undefined });
    publishLiveEvent(business.id, 'whatsapp');
    return 'sent';
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Não foi possível enviar pelo WhatsApp.';
    console.warn(`[deliverydq] aviso de status do pedido ${order.orderNumber} não enviado:`, reason);
    await finish(entry, { status: 'failed', error: reason.slice(0, 300) }).catch(() => undefined);
    return 'failed';
  }
}
