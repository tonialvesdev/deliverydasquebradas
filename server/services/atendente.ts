import Anthropic from '@anthropic-ai/sdk';
import type { Business, MenuProduct, StorefrontSettings, User, WhatsAppMessage } from '../../src/types';
import {
  ATTENDANT_RULES,
  audiosToTranscribe,
  conversationFor,
  DEFAULT_ATTENDANT,
  HUMAN_PAUSE_HOURS,
  onlyUnreadableSinceReply,
  ORDERING_RULES,
  unansweredMessages,
  sanitizeAttendant,
  shouldReply,
  storeContext,
  transcribedText,
  unreadableReply,
  type AttendantSettings
} from '../../src/utils/atendente';
import { isOptOutMessage } from '../../src/utils/automacoes';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { defaultSettings, publicSlug } from '../routes/storefront';
import { getAccessSummary } from './access';
import { withLiveEstimate } from './prazo';
import { menuCategories } from './menuCategories';
import { menuFor } from '../../src/utils/cardapio';
import { sendBotText } from './atendenteEnvio';
import { reportServerError } from './errorReports';
import { publishLiveEvent } from './liveEvents';
import { draftState, handleOrderButton, ORDER_TOOLS, rememberLocation, runOrderTool } from './pedidoWhatsapp';
import { downloadWhatsAppMedia, getConnectionForBusiness } from './whatsapp';
import { MAX_AUDIO_BYTES, transcribeAudio, transcriptionReady } from './ai/transcricao';

/**
 * Atendente de IA no WhatsApp (plano CRM AI). Usa a API do Claude com a chave
 * ANTHROPIC_API_KEY do servidor; sem a chave, a função fica desligada.
 */

export type StoredAttendant = AttendantSettings & {
  id: string;
  businessId: string;
  paused: Record<string, string>;
  /** Quando a equipe clicou em "Retomar o robô" em cada conversa. */
  resumed?: Record<string, string>;
  updatedAt: string;
};
export type AttendantReply = { reply: string; handoff: boolean };

/**
 * Modelo do atendente: Claude Haiku 5.5 (rápido e barato, dá conta da conversa e do pedido). ATTENDANT_MODEL troca
 * só o atendente; ANTHROPIC_MODEL continua valendo para a importação de cardápio.
 */
const MODEL = process.env.ATTENDANT_MODEL?.trim() || 'claude-haiku-5-5';
/** O Haiku não tem o "modelo reserva" do servidor (fallbacks): mandar o parâmetro para ele dá erro. */
const SERVER_FALLBACK = !MODEL.startsWith('claude-haiku');
const COLLECTION = 'ai-attendant';

/**
 * Atendente de IA no WhatsApp: desligado por decisão do negócio (27/11/2026), as respostas automáticas por
 * palavra-chave atendem bem e não custam nada por conversa. ATENDENTE_IA=1 (com a chave da Anthropic) religa.
 */
export const attendantConfigured = () =>
  process.env.ATENDENTE_IA?.trim() === '1' && Boolean(process.env.ANTHROPIC_API_KEY?.trim());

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
export async function contextFor(business: Business, instructions: string, origin: string, withIds = false) {
  const [[saved], products] = await Promise.all([
    readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id),
    readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
  ]);
  // Prazo pela fila da cozinha agora (quando a loja ligou o cálculo), não o número fixo.
  const settings = await withLiveEstimate(business.id, saved ?? defaultSettings(business));
  return storeContext({
    businessName: business.name,
    settings,
    // O mesmo cardápio que o cliente vê agora (sem categoria pausada ou fora do horário).
    products: menuFor(products, await menuCategories(business.id, products), 'storefront'),
    instructions,
    menuUrl: `${origin}/pedido/${settings.slug || publicSlug(business)}`,
    withIds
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

/** Ferramentas de pedido de uma conversa. O limite de passos evita a IA rodar sem fim gastando a chave da loja. */
const MAX_TOOL_STEPS = 6;
type OrderingTools = {
  definitions: Anthropic.Beta.BetaToolUnion[];
  state: string;
  run: (name: string, input: Record<string, unknown>) => Promise<{ content: string; isError?: boolean }>;
  summarySent: () => boolean;
};

const HANDOFF_FALLBACK: AttendantReply = {
  reply: 'Vou chamar alguém da equipe para te ajudar, só um instante!',
  handoff: true
};

/** Pede a resposta ao Claude. Em recusa, corte ou resposta estranha, passa para a equipe. */
export async function generateReply(
  context: string,
  turns: { role: 'user' | 'assistant'; content: string }[],
  ordering?: OrderingTools
): Promise<AttendantReply> {
  if (!turns.length) return HANDOFF_FALLBACK;
  const messages: Anthropic.Beta.BetaMessageParam[] = [...turns];
  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const response = await anthropic().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      ...(SERVER_FALLBACK ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
      ...(ordering ? { tools: ordering.definitions } : {}),
      system: [
        { type: 'text', text: ordering ? ORDERING_RULES : ATTENDANT_RULES },
        { type: 'text', text: context, cache_control: { type: 'ephemeral' } },
        ...(ordering ? [{ type: 'text' as const, text: ordering.state }] : [])
      ],
      messages
    });
    if (response.stop_reason === 'tool_use' && ordering) {
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== 'tool_use') continue;
        // Erro em uma ferramenta volta para a IA explicar ao cliente, em vez de derrubar a conversa.
        const result = await ordering.run(block.name, (block.input ?? {}) as Record<string, unknown>).catch((error) => {
          void reportServerError(error, `ferramenta ${block.name} do atendente`);
          return { content: 'Não foi possível concluir agora. Passe a conversa para a equipe.', isError: true };
        });
        results.push({ type: 'tool_result', tool_use_id: block.id, content: result.content, is_error: result.isError });
      }
      messages.push({ role: 'assistant', content: response.content }, { role: 'user', content: results });
      continue;
    }
    if (response.stop_reason !== 'end_turn') return HANDOFF_FALLBACK;
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text')
      return ordering?.summarySent() ? { reply: '', handoff: false } : HANDOFF_FALLBACK;
    try {
      const parsed = JSON.parse(text.text) as Partial<AttendantReply>;
      const reply = typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 1500) : '';
      if (reply) return { reply, handoff: parsed.handoff === true };
      // Resposta vazia só faz sentido depois do resumo: quem falou com o cliente foi o sistema.
      return ordering?.summarySent() ? { reply: '', handoff: false } : HANDOFF_FALLBACK;
    } catch {
      return HANDOFF_FALLBACK;
    }
  }
  return HANDOFF_FALLBACK;
}

/**
 * Responde a conversa, se ela ainda pede resposta. Quem chama é a fila (atendenteFila.ts), que garante uma resposta
 * por vez em cada conversa e tenta de novo se der erro.
 */
export async function answerConversation(business: Business, contact: string, origin: string) {
  const settings = await attendantFor(business.id);
  let messages = await readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id);
  const decision = shouldReply({
    settings,
    messages,
    contact,
    pausedUntil: settings.paused[contact],
    resumedAt: settings.resumed?.[contact]
  });
  if (!decision.reply) return;
  // "SAIR" é tratado pelo descadastro, que já confirma ao cliente: a IA não responde em cima.
  const lastIncoming = messages
    .filter((message) => message.direction === 'incoming' && message.from === contact)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .at(-1);
  if (lastIncoming && isOptOutMessage(lastIncoming.text)) return;
  // Áudio vira texto antes de a IA ler (cliente que pede por voz é atendido igual a quem escreve).
  if (await transcribeAudios(business.id, contact, messages))
    messages = await readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id);
  // Botão de pedido: quem decide é o sistema, sem a IA no caminho.
  const unanswered = unansweredMessages(messages, contact);
  const pressed = unanswered.filter((message) => message.kind === 'button' && message.replyId).at(-1);
  if (pressed?.replyId && (await handleOrderButton(business, contact, pressed.replyId, origin))) return;
  let summarySent = false;
  if (settings.takeOrders) await rememberLocation(business.id, contact, unanswered);
  const result = onlyUnreadableSinceReply(messages, contact)
    ? { reply: unreadableReply(messages, contact), handoff: false }
    : await generateReply(
        await contextFor(business, settings.instructions, origin, settings.takeOrders),
        conversationFor(messages, contact),
        settings.takeOrders
          ? {
              definitions: ORDER_TOOLS,
              state: await draftState(business.id, contact),
              run: (name, input) =>
                runOrderTool(business, contact, name, input, () => {
                  summarySent = true;
                }),
              summarySent: () => summarySent
            }
          : undefined
      );
  if (!result.reply) return;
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

/**
 * Passa para texto os áudios do cliente ainda sem resposta. Sem a chave da OpenAI, nada muda e o cliente recebe
 * o pedido para escrever. Cada áudio é tentado uma vez: se falhar, fica marcado e o cliente é chamado a repetir.
 * Devolve true se alguma mensagem mudou.
 */
export async function transcribeAudios(businessId: string, contact: string, messages: WhatsAppMessage[]) {
  const pending = audiosToTranscribe(messages, contact);
  if (!pending.length || !transcriptionReady()) return false;
  // Nomes do cardápio como dica: a transcrição acerta melhor "calabresa", "X-tudo", "açaí".
  const products = await readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId);
  const keywords = products.filter((product) => product.available !== false).map((product) => product.name);
  const results = new Map<string, Partial<Pick<WhatsAppMessage, 'text' | 'transcription'>>>();
  for (const message of pending) {
    try {
      const audio = await downloadWhatsAppMedia(businessId, message.mediaId!, MAX_AUDIO_BYTES);
      const transcript = await transcribeAudio(audio, { keywords });
      results.set(
        message.id,
        transcript ? { text: transcribedText(transcript), transcription: 'done' } : { transcription: 'failed' }
      );
    } catch (error) {
      await reportServerError(error, 'transcrição de áudio do WhatsApp');
      results.set(message.id, { transcription: 'failed' });
    }
  }
  await mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
    items: items.map((item) => {
      const change = results.get(item.id);
      return change ? { ...item, ...change } : item;
    }),
    result: true
  }));
  // O painel troca "Áudio enviado pelo cliente" pelo que foi falado.
  publishLiveEvent(businessId, 'whatsapp');
  return true;
}

async function deliver(business: Business, contact: string, result: AttendantReply) {
  await sendBotText(business, contact, result.reply, result.handoff);
  if (result.handoff)
    await saveAttendant(business.id, (current) => ({
      ...current,
      paused: { ...current.paused, [contact]: new Date(Date.now() + HUMAN_PAUSE_HOURS * 3_600_000).toISOString() }
    }));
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
