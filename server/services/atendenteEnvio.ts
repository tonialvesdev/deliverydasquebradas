import { randomUUID } from 'node:crypto';
import type { Business, WhatsAppMessage } from '../../src/types';
import { mutateCollection } from '../database/repository';
import { publishLiveEvent } from './liveEvents';
import { sendWhatsAppButtons, sendWhatsAppText, type WhatsAppButton } from './whatsapp';

/** Mensagens que o atendente envia sozinho: saem pelo WhatsApp e ficam na conversa, marcadas como resposta da IA. */

async function record(business: Business, contact: string, text: string, providerId: string, handoff?: boolean) {
  const sent: WhatsAppMessage = {
    id: randomUUID(),
    businessId: business.id,
    providerId,
    direction: 'outgoing',
    from: 'business',
    to: contact,
    text,
    status: 'sent',
    createdAt: new Date().toISOString(),
    bot: true,
    handoff: handoff || undefined
  };
  await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
    items: [...items, sent],
    result: true
  }));
  publishLiveEvent(business.id, 'whatsapp');
}

export async function sendBotText(business: Business, contact: string, text: string, handoff?: boolean) {
  await record(business, contact, text, await sendWhatsAppText(business.id, contact, text), handoff);
}

/** Limite do WhatsApp para o texto de uma mensagem com botões. */
const MAX_BUTTON_BODY = 1024;

/** Mensagem com botões. Texto longo demais vai numa mensagem própria, e os botões logo depois. */
export async function sendBotButtons(
  business: Business,
  contact: string,
  text: string,
  buttons: WhatsAppButton[],
  shortText: string
) {
  if (text.length > MAX_BUTTON_BODY) await sendBotText(business, contact, text);
  const body = text.length > MAX_BUTTON_BODY ? shortText : text;
  await record(business, contact, body, await sendWhatsAppButtons(business.id, contact, body, buttons));
}
