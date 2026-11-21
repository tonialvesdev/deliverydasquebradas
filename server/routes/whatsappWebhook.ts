import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { Router, raw } from 'express';
import type { WhatsAppMessage } from '../../src/types';
import { publicOrigin } from '../auth/passwordReset';
import { confirmarDescadastros, gravarRecebidas } from '../services/whatsappRecebidas';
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
    const fresh = await gravarRecebidas(received, publicOrigin(req));
    res.sendStatus(200);
    await confirmarDescadastros(fresh);
  })
);

export default router;
