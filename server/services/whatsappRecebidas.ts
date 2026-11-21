import type { Business, WhatsAppMessage } from '../../src/types';
import { isOptOutMessage } from '../../src/utils/automacoes';
import { mutateCollection, readCollection } from '../database/repository';
import { handleOptOut, recordOptOut } from './automations';
import { reportServerError } from './errorReports';
import { publishLiveEvent } from './liveEvents';
import { enqueueReplies } from './atendenteFila';

/**
 * Caminho comum das mensagens recebidas, venham da Meta (webhook) ou do WhatsApp Web (QR Code ou número):
 * fila do atendente de IA, "SAIR" das automações, gravação sem repetidas e aviso ao painel.
 *
 * Devolve as mensagens que eram novas. O "SAIR" é confirmado ao cliente por `confirmarDescadastros`, que o
 * webhook chama depois de responder à Meta (a confirmação não pode atrasar a resposta).
 */
export async function gravarRecebidas(received: WhatsAppMessage[], origin: string) {
  const notOptOut = (message: WhatsAppMessage) => !isOptOutMessage(message.text);
  // Antes de gravar: se o servidor cair aqui no meio, a Meta reenvia e nada se perde. Depois de gravada, a mensagem
  // reenviada conta como repetida e não entraria mais na fila. Erro aqui sobe, e a Meta reenvia.
  await enqueueReplies(received.filter(notOptOut), origin);
  // Também antes de gravar: um "SAIR" não pode se perder numa queda. Repetir não muda nada.
  for (const message of received) if (!notOptOut(message)) await recordOptOut(message.businessId, message.from);
  // A Meta reenvia o mesmo aviso quando não recebe resposta a tempo: mensagem repetida não entra (nem é respondida) de novo.
  const fresh = received.length
    ? ((await mutateCollection<WhatsAppMessage, WhatsAppMessage[]>('whatsapp-messages', (items) => {
        const known = new Set(items.map((item) => item.providerId));
        const added = received.filter(
          (message, index) =>
            !known.has(message.providerId) &&
            received.findIndex((other) => other.providerId === message.providerId) === index
        );
        return added.length ? { items: [...items, ...added], result: added } : null;
      })) ?? [])
    : [];
  new Set(fresh.map((message) => message.businessId)).forEach((businessId) => publishLiveEvent(businessId, 'whatsapp'));
  // De novo: a fila pode ter rodado antes de a mensagem estar gravada e encerrado a conversa como já respondida.
  await enqueueReplies(fresh.filter(notOptOut), origin).catch((error) =>
    reportServerError(error, 'fila do atendente de IA')
  );
  return fresh;
}

/** "SAIR": o cliente sai das automações e recebe a confirmação (o atendente de IA não responde essa mensagem). */
export async function confirmarDescadastros(fresh: WhatsAppMessage[]) {
  const optOuts = fresh.filter((message) => message.direction === 'incoming' && isOptOutMessage(message.text));
  for (const message of optOuts) {
    const business = (await readCollection<Business>('businesses')).find((item) => item.id === message.businessId);
    await handleOptOut(message.businessId, message.from, business?.name ?? 'loja').catch((error) =>
      reportServerError(error, 'descadastro do WhatsApp')
    );
  }
}
