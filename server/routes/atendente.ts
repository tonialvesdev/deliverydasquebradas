import { Router } from 'express';
import type { WhatsAppMessage } from '../../src/types';
import { publicOrigin } from '../auth/passwordReset';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireFeature } from '../services/access';
import {
  attendantConfigured,
  attendantFor,
  contextFor,
  generateReply,
  saveAttendant,
  updateAttendantSettings
} from '../services/atendente';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';
import { getConnectionForBusiness } from '../services/whatsapp';
import { wrap } from '../utils/asyncHandler';

/** Atendente de IA no WhatsApp: configuração, conversas passadas para a equipe e teste. */
const router = Router();
router.use(requireAuth, requirePermission('ai'), requireFeature('ai'));

/** Testes pelo painel por estabelecimento por hora (cada um é uma chamada paga à API). */
const TEST_LIMIT_PER_HOUR = 40;
const tests = new Map<string, number[]>();

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [settings, connection, messages] = await Promise.all([
      attendantFor(business.id),
      getConnectionForBusiness(business.id),
      readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id)
    ]);
    const now = Date.now();
    // Conversas que a IA passou para a equipe e ainda estão esperando alguém.
    const handoffs = Object.entries(settings.paused)
      .filter(([, until]) => Date.parse(until) > now)
      .map(([contact, until]) => {
        const own = messages.filter(
          (message) => (message.direction === 'incoming' ? message.from : message.to) === contact
        );
        const lastIncoming = [...own].reverse().find((message) => message.direction === 'incoming');
        return {
          contact,
          until,
          name: lastIncoming?.contactName ?? '',
          lastText: lastIncoming?.text ?? '',
          lastAt: lastIncoming?.createdAt ?? ''
        };
      })
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
    const since = now - 7 * 86_400_000;
    const repliesWeek = messages.filter((message) => message.bot && Date.parse(message.createdAt) >= since).length;
    res.json({
      enabled: settings.enabled,
      instructions: settings.instructions,
      takeOrders: settings.takeOrders === true,
      configured: attendantConfigured(),
      whatsappConnected: Boolean(connection),
      handoffs,
      repliesWeek
    });
  })
);

router.put(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const saved = await updateAttendantSettings(business.id, req.body);
    res.json({
      enabled: saved?.enabled ?? false,
      instructions: saved?.instructions ?? '',
      takeOrders: saved?.takeOrders === true
    });
  })
);

/** Devolve a conversa para a IA antes do prazo. */
router.delete(
  '/handoffs/:contact',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const contact = String(req.params.contact);
    await saveAttendant(business.id, (current) => {
      const { [contact]: _removed, ...paused } = current.paused;
      return { ...current, paused };
    });
    res.status(204).end();
  })
);

/** Conversa de teste no painel, com as informações e regras atuais (nada vai para o WhatsApp). */
router.post(
  '/test',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!attendantConfigured())
      return res
        .status(503)
        .json({ message: 'O atendente de IA ainda não foi ativado neste servidor (falta a chave ANTHROPIC_API_KEY).' });
    const raw: unknown[] = Array.isArray(req.body?.messages) ? req.body.messages.slice(-16) : [];
    const turns = raw.flatMap((item) => {
      const entry = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const content = typeof entry.content === 'string' ? entry.content.trim().slice(0, 1000) : '';
      return content && (entry.role === 'user' || entry.role === 'assistant')
        ? ([{ role: entry.role, content }] as { role: 'user' | 'assistant'; content: string }[])
        : [];
    });
    while (turns.length && turns[0].role !== 'user') turns.shift();
    if (!turns.length || turns[turns.length - 1].role !== 'user')
      return res.status(400).json({ message: 'Escreva uma mensagem de cliente para testar.' });
    const now = Date.now();
    const recent = (tests.get(business.id) ?? []).filter((at) => now - at < 3_600_000);
    if (recent.length >= TEST_LIMIT_PER_HOUR)
      return res.status(429).json({ message: 'Muitos testes nesta hora. Tente de novo daqui a pouco.' });
    tests.set(business.id, [...recent, now]);
    const instructions =
      typeof req.body?.instructions === 'string'
        ? req.body.instructions.slice(0, 2000)
        : (await attendantFor(business.id)).instructions;
    try {
      res.json(await generateReply(await contextFor(business, instructions, publicOrigin(req)), turns));
    } catch (error) {
      console.error('[atendente de IA] teste', error instanceof Error ? error.message : error);
      res.status(502).json({ message: 'A IA não respondeu agora. Tente de novo em instantes.' });
    }
  })
);

export default router;
