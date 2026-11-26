import { paymentsSentence } from '../../src/utils/formasPagamento';
import { pixOnlineAtivo } from './payments/settings';
import type {
  Business,
  StorefrontDelivery,
  StorefrontOrder,
  StorefrontSettings,
  WhatsAppMessage
} from '../../src/types';
import { HUMAN_PAUSE_HOURS, shouldReply, unansweredMessages } from '../../src/utils/atendente';
import { openingStatus, weekSummary } from '../../src/utils/horario';
import {
  composeAutoReply,
  findCep,
  DEFAULT_AUTO_REPLIES,
  type DeliveryCheck,
  fillTemplate,
  sanitizeAutoReplies,
  type AutoReplySettings
} from '../../src/utils/respostasAutomaticas';
import { customerOrderNumber, orderSummary } from '../../src/utils/avisos';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { defaultSettings, matchingZone, publicSlug } from '../routes/storefront';
import { attendantFor, saveAttendant } from './atendente';
import { sendBotText } from './atendenteEnvio';
import { withLiveEstimate } from './prazo';
import { getConnectionForBusiness } from './whatsapp';
import { pointFromCep } from './geocoding';

/**
 * Atendente automático SEM IA (grátis): responde no WhatsApp por palavras-chave, com os textos da loja e os dados
 * do sistema (link do cardápio, horário, entrega, pagamento, endereço, situação do pedido). Usa a mesma fila e as
 * mesmas pausas do atendente de IA: a equipe escreveu ou pausou a conversa, ele fica quieto.
 */

const COLLECTION = 'auto-replies';
type StoredAutoReplies = AutoReplySettings & { id: string; businessId: string; updatedAt: string };

export async function autoRepliesFor(businessId: string): Promise<AutoReplySettings> {
  const [saved] = await readCollectionBy<StoredAutoReplies>(COLLECTION, 'businessId', businessId);
  return saved ? sanitizeAutoReplies(saved, DEFAULT_AUTO_REPLIES) : DEFAULT_AUTO_REPLIES;
}

export async function saveAutoReplies(businessId: string, value: unknown) {
  const current = await autoRepliesFor(businessId);
  const saved: StoredAutoReplies = {
    ...sanitizeAutoReplies(value, current),
    id: businessId,
    businessId,
    updatedAt: new Date().toISOString()
  };
  await mutateCollection<StoredAutoReplies, true>(COLLECTION, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), saved],
    result: true
  }));
  return saved;
}

/** A loja ligou as respostas automáticas e o WhatsApp está conectado? */
export async function autoReplyBusiness(businessId: string) {
  const [business] = await readCollectionBy<Business>('businesses', 'id', businessId);
  if (!business) return null;
  const [settings, connection] = await Promise.all([autoRepliesFor(businessId), getConnectionForBusiness(businessId)]);
  return settings.enabled && connection ? business : null;
}

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const lastDigits = (value: string) => value.replace(/\D/g, '').slice(-10);

/**
 * Situação do pedido para "cadê meu pedido?" e "Quero acompanhar meu pedido #N" (botão do cardápio). Acha pelo
 * número citado na mensagem ou, sem número, pelo último pedido deste telefone (últimos 2 dias). O resumo completo
 * (itens, nome, endereço, pagamento) só vai para o telefone do próprio pedido: outro número recebe só a situação.
 */
export function orderSituation(orders: StorefrontOrder[], contact: string, origin: string, now: number, text = '') {
  const since = now - 2 * 86_400_000;
  const recent = orders
    .filter((item) => Date.parse(item.createdAt) >= since)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const own = (item: StorefrontOrder) => lastDigits(item.customerPhone ?? '') === lastDigits(contact);
  const cited = Number(/#\s*(\d{1,6})\b/.exec(text)?.[1] ?? /pedido\D{0,12}(\d{1,6})\b/i.exec(text)?.[1] ?? 0);
  const order =
    (cited
      ? (recent.find((item) => own(item) && (item.ticketNumber === cited || item.orderNumber === cited)) ??
        recent.find((item) => item.ticketNumber === cited || item.orderNumber === cited))
      : undefined) ?? recent.find(own);
  if (!order)
    return 'Não encontrei um pedido recente neste número. Se você pediu pelo cardápio, o link para acompanhar veio na confirmação do pedido.';
  const number = customerOrderNumber(order);
  // Pedido de outro telefone: nada sai daqui. O link abre a página do pedido (nome, endereço, itens e onde o
  // entregador está), e quem só sabe o número do pedido não pode ver isso.
  if (!own(order))
    return 'Esse pedido não foi feito por este número. Para acompanhar, escreva do WhatsApp usado no pedido ou abra o link que veio na confirmação.';
  const link = order.publicToken ? `\nAcompanhe: ${origin}/pedido/status/${order.publicToken}` : '';
  const follow = /acompanhar/i.test(text) && order.status !== 'finished' && order.status !== 'cancelled';
  const intro = follow ? 'Pronto! Você vai receber por aqui cada etapa do seu pedido. ✅\n\n' : '';
  return `${intro}Pedido #${number}\n${orderSummary(order)}${link}`;
}

/** Os dados que entram nos textos ({link}, {horario}, {entrega}…). */
async function replyData(
  business: Business,
  contact: string,
  messages: WhatsAppMessage[],
  origin: string,
  text: string,
  /** Ponto do CEP ou da localização que o cliente mandou (null: CEP não encontrado). */
  point?: [number, number] | null
) {
  const [[saved], [delivery], orders] = await Promise.all([
    readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id),
    readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
  ]);
  const settings = await withLiveEstimate(business.id, saved ?? defaultSettings(business));
  const opening = openingStatus(settings.openingHours);
  const open = settings.acceptingOrders && opening.open;
  const name =
    [...messages]
      .reverse()
      .find((message) => message.direction === 'incoming' && message.from === contact && message.contactName)
      ?.contactName?.split(/\s+/)[0] ?? '';
  const hours = settings.openingHours?.enabled
    ? weekSummary(settings.openingHours)
        .map((line) => `${line.days}: ${line.hours}`)
        .join('; ')
    : 'veja no cardápio quando estamos abertos';
  const modes = [
    settings.deliveryEnabled
      ? `Entregamos: taxa a partir de ${money(settings.defaultDeliveryFee)}, cerca de ${settings.estimatedDeliveryMinutes} min.`
      : '',
    settings.pickupEnabled ? `Retirada no local: cerca de ${settings.estimatedPickupMinutes} min.` : ''
  ].filter(Boolean);
  const address = delivery?.address;
  const data: Record<string, string> = {
    cliente: name,
    loja: business.name,
    link: `${origin}/pedido/${settings.slug || publicSlug(business)}`,
    horario: hours,
    situacao: open ? 'Agora estamos abertos!' : 'Agora estamos fechados.',
    entrega: modes.join('\n') || 'Consulte as opções de entrega no cardápio.',
    pagamentos: paymentsSentence(settings, Boolean(settings.pix?.enabled && pixOnlineAtivo())),
    endereco: address?.street
      ? `${address.street}, ${address.number} – ${address.neighborhood}, ${address.city}/${address.state}`
      : 'responda *atendente* que a equipe te passa o endereço',
    pedido: orderSituation(orders, contact, origin, Date.now(), text),
    taxa: ''
  };
  let deliveryCheck: DeliveryCheck | undefined;
  if (point === null) deliveryCheck = 'unknown';
  else if (point) {
    const zone = settings.deliveryEnabled ? matchingZone(delivery?.zones ?? [], point) : undefined;
    deliveryCheck = zone ? 'inside' : 'outside';
    if (zone) data.taxa = zone.fee > 0 ? money(zone.fee) : 'grátis';
  }
  // Com áreas cadastradas, qualquer pergunta de entrega pede o CEP ou a localização (a taxa certa é a da área).
  const zonesReady = Boolean(settings.deliveryEnabled && delivery?.zones.some((zone) => zone.active));
  return { data, open, deliveryCheck, zonesReady };
}

/** Responde a conversa por regras (sem IA), se ela ainda pede resposta. Chamado pela fila do atendente. */
export async function answerWithRules(business: Business, contact: string, origin: string) {
  const [settings, attendant, messages] = await Promise.all([
    autoRepliesFor(business.id),
    attendantFor(business.id),
    readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id)
  ]);
  if (!settings.enabled) return;
  // Mesmas pausas do atendente de IA: a equipe escreveu nas últimas horas, pausou a conversa ou passou do limite.
  const decision = shouldReply({
    settings: { ...attendant, enabled: true },
    messages,
    contact,
    pausedUntil: attendant.paused[contact],
    resumedAt: attendant.resumed?.[contact]
  });
  const unanswered = unansweredMessages(messages, contact).filter((message) => message.direction === 'incoming');
  // A localização chega com o texto "Localização enviada pelo cliente": fica de fora das palavras-chave
  // (senão "localização" responderia o endereço da loja) e é respondida pela área de entrega.
  const text = unanswered
    .filter((message) => !message.location)
    .map((message) => message.text ?? '')
    .join('\n');
  // "Quero acompanhar meu pedido" (botão do cardápio) é respondido mesmo em conversa que a equipe já atendeu.
  const followRequest = /acompanhar\s+(o\s+|meu\s+)?pedido/i.test(text);
  if (!decision.reply && !(followRequest && (decision.reason === 'human' || decision.reason === 'paused'))) return;
  const since = Date.now() - HUMAN_PAUSE_HOURS * 3_600_000;
  const botReplies = messages
    .filter((message) => message.bot && message.to === contact && Date.parse(message.createdAt) >= since)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // A última localização que o cliente mandou (📎 → Localização): o robô responde se entrega lá e a taxa.
  const location = [...unanswered].reverse().find((message) => message.location)?.location;
  let point: [number, number] | null | undefined = location ? [location.latitude, location.longitude] : undefined;
  // Ou o CEP escrito na mensagem ("meu CEP é 89010-000"): vira um ponto no mapa (null se não existir).
  const cep = point ? undefined : findCep(text);
  if (cep) point = await pointFromCep(cep).catch(() => null);
  const { data, open, deliveryCheck, zonesReady } = await replyData(business, contact, messages, origin, text, point);
  const reply = composeAutoReply({
    settings,
    text,
    firstContact: botReplies.length === 0,
    fallbackSent: botReplies.at(-1)?.text === fillTemplate(settings.fallback, data),
    open,
    data,
    deliveryCheck,
    zonesReady
  });
  if (!reply) return;
  await sendBotText(business, contact, reply.text, reply.handoff);
  if (reply.handoff)
    await saveAttendant(business.id, (current) => ({
      ...current,
      paused: { ...current.paused, [contact]: new Date(Date.now() + HUMAN_PAUSE_HOURS * 3_600_000).toISOString() }
    }));
}
