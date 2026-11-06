import Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'node:crypto';
import type { Business, MenuProduct, StorefrontSettings, User, WhatsAppMessage } from '../../src/types';
import {
  ATTENDANT_RULES,
  conversationFor,
  DEFAULT_ATTENDANT,
  HUMAN_PAUSE_HOURS,
  onlyUnreadableSinceReply,
  sanitizeAttendant,
  shouldReply,
  storeContext,
  UNREADABLE_REPLY,
  type AttendantSettings
} from '../../src/utils/atendente';
import { isOptOutMessage } from '../../src/utils/automacoes';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { defaultSettings, publicSlug } from '../routes/storefront';
import { getAccessSummary } from './access';
import { menuCategories } from './menuCategories';
import { menuFor } from '../../src/utils/cardapio';
import { publishLiveEvent } from './liveEvents';
import { getConnectionForBusiness, sendWhatsAppText } from './whatsapp';

/**
 * Atendente de IA no WhatsApp (plano CRM AI). Usa a API do Claude com a chave
 * ANTHROPIC_API_KEY do servidor; sem a chave, a função fica desligada.
 */

export type StoredAttendant = AttendantSettings & {
  id: string;
  businessId: string;
  paused: Record<string, string>;
  updatedAt: string;
};
export type AttendantReply = { reply: string; handoff: boolean };

const MODEL = process.env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-5';
const COLLECTION = 'ai-attendant';

export const attendantConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic({ timeout: 60_000, maxRetries: 2 }));

export async function attendantFor(businessId: string): Promise<StoredAttendant> {
  const [saved] = await readCollectionBy<StoredAttendant>(COLLECTION, 'businessId', businessId);
  return saved ?? { ...DEFAULT_ATTENDANT, id: businessId, businessId, paused: {}, updatedAt: '' };
}

export async function saveAttendant(businessId: string, change: (current: StoredAttendant) => StoredAttendant) {
  return mutateCollection<StoredAttendant, StoredAttendant>(COLLECTION, (items) => {
    const index = items.findIndex((item) => item.businessId === businessId);
    const current =
      index >= 0 ? items[index] : { ...DEFAULT_ATTENDANT, id: businessId, businessId, paused: {}, updatedAt: '' };
    const next = { ...change(current), updatedAt: new Date().toISOString() };
    const list = [...items];
    if (index >= 0) list[index] = next;
    else list.push(next);
    return { items: list, result: next };
  });
}

export const updateAttendantSettings = (businessId: string, value: unknown) =>
  saveAttendant(businessId, (current) => ({ ...current, ...sanitizeAttendant(value) }));

/** Informações da loja que a IA usa para responder. */
export async function contextFor(business: Business, instructions: string, origin: string) {
  const [[saved], products] = await Promise.all([
    readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id),
    readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
  ]);
  const settings = saved ?? defaultSettings(business);
  return storeContext({
    businessName: business.name,
    settings,
    // O mesmo cardápio que o cliente vê agora (sem categoria pausada ou fora do horário).
    products: menuFor(products, await menuCategories(business.id, products), 'storefront'),
    instructions,
    menuUrl: `${origin}/pedido/${settings.slug || publicSlug(business)}`
  });
}

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Mensagem para enviar ao cliente no WhatsApp.' },
    handoff: { type: 'boolean', description: 'true quando a conversa deve passar para alguém da equipe.' }
  },
  required: ['reply', 'handoff'],
  additionalProperties: false
};

const HANDOFF_FALLBACK: AttendantReply = {
  reply: 'Vou chamar alguém da equipe para te ajudar, só um instante!',
  handoff: true
};

/** Pede a resposta ao Claude. Em recusa, corte ou resposta estranha, passa para a equipe. */
export async function generateReply(
  context: string,
  turns: { role: 'user' | 'assistant'; content: string }[]
): Promise<AttendantReply> {
  if (!turns.length) return HANDOFF_FALLBACK;
  const response = await anthropic().beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
    system: [
      { type: 'text', text: ATTENDANT_RULES },
      { type: 'text', text: context, cache_control: { type: 'ephemeral' } }
    ],
    messages: turns
  });
  if (response.stop_reason !== 'end_turn') return HANDOFF_FALLBACK;
  const text = response.content.find((block) => block.type === 'text');
  if (!text || text.type !== 'text') return HANDOFF_FALLBACK;
  try {
    const parsed = JSON.parse(text.text) as Partial<AttendantReply>;
    const reply = typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 1500) : '';
    return reply ? { reply, handoff: parsed.handoff === true } : HANDOFF_FALLBACK;
  } catch {
    return HANDOFF_FALLBACK;
  }
}

/**
 * Responde a conversa, se ela ainda pede resposta. Quem chama é a fila (atendenteFila.ts), que garante uma resposta
 * por vez em cada conversa e tenta de novo se der erro.
 */
export async function answerConversation(business: Business, contact: string, origin: string) {
  const settings = await attendantFor(business.id);
  const messages = await readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id);
  const decision = shouldReply({ settings, messages, contact, pausedUntil: settings.paused[contact] });
  if (!decision.reply) return;
  // "SAIR" é tratado pelo descadastro, que já confirma ao cliente: a IA não responde em cima.
  const lastIncoming = messages
    .filter((message) => message.direction === 'incoming' && message.from === contact)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1);
  if (lastIncoming && isOptOutMessage(lastIncoming.text)) return;
  const result = onlyUnreadableSinceReply(messages, contact)
    ? { reply: UNREADABLE_REPLY, handoff: false }
    : await generateReply(
        await contextFor(business, settings.instructions, origin),
        conversationFor(messages, contact)
      );
  // A equipe pode ter respondido enquanto a IA pensava: nesse caso, nada sai.
  const fresh = await readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id);
  if (
    fresh.some(
      (message) =>
        message.direction === 'outgoing' &&
        message.to === contact &&
        !message.bot &&
        !messages.some((old) => old.id === message.id)
    )
  )
    return;
  await deliver(business, contact, result);
}

async function deliver(business: Business, contact: string, result: AttendantReply) {
  const providerId = await sendWhatsAppText(business.id, contact, result.reply);
  const sent: WhatsAppMessage = {
    id: randomUUID(),
    businessId: business.id,
    providerId,
    direction: 'outgoing',
    from: 'business',
    to: contact,
    text: result.reply,
    status: 'sent',
    createdAt: new Date().toISOString(),
    bot: true,
    handoff: result.handoff || undefined
  };
  await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
    items: [...items, sent],
    result: true
  }));
  if (result.handoff)
    await saveAttendant(business.id, (current) => ({
      ...current,
      paused: { ...current.paused, [contact]: new Date(Date.now() + HUMAN_PAUSE_HOURS * 3_600_000).toISOString() }
    }));
  publishLiveEvent(business.id, 'whatsapp');
}

/** A IA não conseguiu responder depois de várias tentativas: avisa o cliente e a conversa passa para a equipe. */
export async function handOffAfterFailure(business: Business, contact: string) {
  await deliver(business, contact, HANDOFF_FALLBACK);
}

/** A loja está com o atendente ligado, o WhatsApp conectado e um plano que libera a IA? Devolve a loja, se sim. */
export async function eligibleBusiness(businessId: string) {
  const [business] = await readCollectionBy<Business>('businesses', 'id', businessId);
  if (!business) return null;
  const [[owner], settings, connection] = await Promise.all([
    readCollectionBy<User>('users', 'id', business.userId),
    attendantFor(business.id),
    getConnectionForBusiness(business.id)
  ]);
  // Mesma regra do painel: o plano do dono precisa liberar a IA.
  if (!owner || !settings.enabled || !connection || !(await getAccessSummary(owner)).features.includes('ai'))
    return null;
  return business;
}
