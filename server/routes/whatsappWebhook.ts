import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { Router, raw } from 'express';
import type { Business, WhatsAppMessage } from '../../src/types';
import { isOptOutMessage } from '../../src/utils/automacoes';
import { mutateCollection, readCollection } from '../database/repository';
import { handleOptOut, recordOptOut } from '../services/automations';
import { reportServerError } from '../services/errorReports';
import { publishLiveEvent } from '../services/liveEvents';
import { enqueueReplies } from '../services/atendenteFila';
import { publicOrigin } from '../auth/passwordReset';
import { findConnectionByPhoneNumberId, getMetaConfig } from '../services/whatsapp';
import { parseInboundMessage } from '../services/whatsappInbound';
import { wrap } from '../utils/asyncHandler';

const router = Router();

router.get('/', (req, res) => {
  const config = getMetaConfig();
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && config.verifyToken && token === config.verifyToken)
    return res.status(200).send(String(challenge || ''));
  return res.sendStatus(403);
});

router.post(
  '/',
  raw({ type: 'application/json', limit: '2mb' }),
  wrap(async (req, res) => {
    const config = getMetaConfig();
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const signature = req.header('x-hub-signature-256') || '';
    const expected = `sha256=${createHmac('sha256', config.appSecret).update(body).digest('hex')}`;
    const valid = Boolean(
      config.appSecret &&
        signature.length === expected.length &&
        timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    );
    if (!valid) return res.sendStatus(401);

    const payload = JSON.parse(body.toString('utf8')) as any;
    const received: WhatsAppMessage[] = [];
    for (const entry of payload.entry || [])
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const names = new Map<string, string>(
          (value.contacts || []).map((contact: any): [string, string] => [
            String(contact.wa_id),
            String(contact.profile?.name || '')
          ])
        );
        const connection = await findConnectionByPhoneNumberId(String(value.metadata?.phone_number_id || ''));
        if (!connection) continue;
        for (const item of value.messages || []) {
          const content = parseInboundMessage(item);
          if (!content || !item.id || !item.from) continue;
          received.push({
            ...content,
            id: randomUUID(),
            businessId: connection.businessId,
            providerId: item.id,
            direction: 'incoming',
            from: item.from,
            to: value.metadata?.display_phone_number || 'business',
            contactName: names.get(String(item.from)) || undefined,
            status: 'received',
            createdAt: new Date(Number(item.timestamp) * 1000).toISOString()
          });
        }
      }
    // Antes de gravar: se o servidor cair aqui no meio, a Meta reenvia e nada se perde. Depois de gravada, a mensagem
    // reenviada conta como repetida e não entraria mais na fila. Erro aqui devolve 500, e a Meta reenvia.
    const origin = publicOrigin(req);
    const notOptOut = (message: WhatsAppMessage) => !isOptOutMessage(message.text);
    await enqueueReplies(received.filter(notOptOut), origin);
    // Também antes de gravar: um "SAIR" não pode se perder numa queda. Repetir não muda nada, e erro aqui devolve 500.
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
    new Set(fresh.map((message) => message.businessId)).forEach((businessId) =>
      publishLiveEvent(businessId, 'whatsapp')
    );
    // De novo: a fila pode ter rodado antes de a mensagem estar gravada e encerrado a conversa como já respondida.
    await enqueueReplies(fresh.filter(notOptOut), origin).catch((error) =>
      reportServerError(error, 'fila do atendente de IA')
    );
    res.sendStatus(200);
    // "SAIR": o cliente sai das automações e recebe a confirmação (o atendente de IA não responde essa mensagem).
    const optOuts = fresh.filter((message) => isOptOutMessage(message.text));
    for (const message of optOuts) {
      const business = (await readCollection<Business>('businesses')).find((item) => item.id === message.businessId);
      await handleOptOut(message.businessId, message.from, business?.name ?? 'loja').catch((error) =>
        reportServerError(error, 'descadastro do WhatsApp')
      );
    }
  })
);

export default router;
