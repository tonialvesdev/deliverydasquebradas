import type { AbandonedCheckout, WhatsAppMessage } from '../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { reportServerError } from './errorReports';
import { validCpf } from './fiscal/nfce';

/**
 * Tempo de guarda dos dados pessoais (LGPD, art. 15 e 16): o que deixou de ser necessário sai do banco sozinho.
 * Pedidos e notas fiscais não entram aqui: são registros financeiros e fiscais, com prazo próprio. Quando o cliente
 * pede a exclusão, eles são anonimizados (services/privacy.ts).
 */

const SETTINGS = 'data-retention-settings';
const DAY = 86_400_000;
const CHECK_INTERVAL_MS = 3_600_000;
const FIRST_CHECK_MS = 60_000;

export const CONVERSATION_DAY_OPTIONS = [30, 90, 180, 365];
export const DEFAULT_CONVERSATION_DAYS = 180;
/** Checkout abandonado só serve para o recuperador de vendas, que trabalha com o que é recente. */
export const ABANDONED_CHECKOUT_DAYS = 90;
/** A IA precisa do CPF só durante a conversa, cujo histórico vale por 24 horas. */
export const CPF_MASK_AFTER_MS = DAY;
const MASKED_CPF = '***.***.***-**';

export type RetentionSettings = { id: string; businessId: string; conversationDays: number; updatedAt: string };

export async function retentionSettingsFor(businessId: string) {
  const [saved] = await readCollectionBy<RetentionSettings>(SETTINGS, 'businessId', businessId);
  return { conversationDays: saved?.conversationDays ?? DEFAULT_CONVERSATION_DAYS };
}

/** Devolve as configurações salvas, ou null se o prazo não for um dos oferecidos. */
export async function saveRetentionSettings(businessId: string, conversationDays: unknown, now = Date.now()) {
  if (typeof conversationDays !== 'number' || !CONVERSATION_DAY_OPTIONS.includes(conversationDays)) return null;
  const saved: RetentionSettings = {
    id: businessId,
    businessId,
    conversationDays,
    updatedAt: new Date(now).toISOString()
  };
  await mutateCollection<RetentionSettings, true>(SETTINGS, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), saved],
    result: true
  }));
  return { conversationDays };
}

/** Troca por asteriscos só o que é CPF de verdade: um telefone de 11 dígitos não passa na conferência dos dígitos. */
export const maskCpf = (text: string) =>
  text.replace(/\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2}\b/g, (found) =>
    validCpf(found.replace(/\D/g, '')) ? MASKED_CPF : found
  );

/** Uma volta da limpeza. Devolve o que foi feito, para o registro e os testes. */
export async function runDataRetention(now = Date.now()) {
  const settings = await readCollection<RetentionSettings>(SETTINGS);
  const daysOf = (businessId: string) =>
    settings.find((item) => item.businessId === businessId)?.conversationDays ?? DEFAULT_CONVERSATION_DAYS;

  const conversations = (await mutateCollection<WhatsAppMessage, { removed: number; masked: number }>(
    'whatsapp-messages',
    (messages) => {
      let masked = 0;
      const kept = messages
        .filter((message) => now - Date.parse(message.createdAt) < daysOf(message.businessId) * DAY)
        .map((message) => {
          if (message.direction !== 'incoming' || now - Date.parse(message.createdAt) < CPF_MASK_AFTER_MS)
            return message;
          const text = maskCpf(message.text);
          if (text === message.text) return message;
          masked += 1;
          return { ...message, text };
        });
      const removed = messages.length - kept.length;
      return removed || masked ? { items: kept, result: { removed, masked } } : null;
    }
  )) ?? { removed: 0, masked: 0 };

  const checkouts =
    (await mutateCollection<AbandonedCheckout, number>('abandoned-checkouts', (items) => {
      const kept = items.filter((item) => now - Date.parse(item.updatedAt) < ABANDONED_CHECKOUT_DAYS * DAY);
      return kept.length === items.length ? null : { items: kept, result: items.length - kept.length };
    })) ?? 0;

  return { messagesRemoved: conversations.removed, cpfsMasked: conversations.masked, checkoutsRemoved: checkouts };
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Confere de hora em hora, como a cópia de segurança: o sistema costuma ficar aberto por dias. */
export function startDataRetentionWorker() {
  if (timer) return;
  const check = () => {
    runDataRetention().catch((error) => void reportServerError(error, 'tempo de guarda dos dados'));
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  timer = setInterval(check, CHECK_INTERVAL_MS);
  timer.unref();
}
