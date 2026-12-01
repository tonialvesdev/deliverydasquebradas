import { Router, raw } from 'express';
import { getMetaServerConfig, importMetaLead, verifyMetaSignature } from '../services/meta';
import { wrap } from '../utils/asyncHandler';

const router = Router();

router.get('/', (req, res) => {
  const config = getMetaServerConfig();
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
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!verifyMetaSignature(body, req.header('x-hub-signature-256') || '')) return res.sendStatus(401);

    let payload: any;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return res.sendStatus(400);
    }

    for (const entry of payload.entry || []) {
      const pageId = String(entry.id || '');
      for (const change of entry.changes || []) {
        if (change.field !== 'leadgen') continue;
        const providerId = String(change.value?.leadgen_id || '');
        if (!pageId || !providerId) continue;
        try {
          await importMetaLead(pageId, providerId);
        } catch (error) {
          console.warn('[deliverydq] lead da Meta não importado:', error instanceof Error ? error.message : error);
        }
      }
    }
    res.sendStatus(200);
  })
);

export default router;
