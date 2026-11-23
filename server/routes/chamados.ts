import { Router } from 'express';
import type { User } from '../../src/types';
import { ticketInput, ticketText } from '../../src/utils/chamados';
import { findOne } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { addTicketMessage, markTicketSeen, openTicket, TicketError, ticketsOf } from '../services/chamados';
import { currentBusiness } from '../services/currentBusiness';
import { wrap } from '../utils/asyncHandler';

/** Chamados de suporte do lado da loja: abrir, ver as respostas e responder. Qualquer pessoa da equipe da loja. */
const router = Router();
router.use(requireAuth);

const handle = (error: unknown, res: import('express').Response) => {
  if (error instanceof TicketError) return res.status(error.status).json({ message: error.message });
  throw error;
};

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json({ tickets: await ticketsOf(business.id) });
  })
);

router.post(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const [user, business] = await Promise.all([findOne<User>('users', req.userId!), currentBusiness(req.userId!)]);
    if (!user || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const input = ticketInput(req.body);
    if (typeof input === 'string') return res.status(400).json({ message: input });
    const context = {
      page: typeof req.body?.page === 'string' ? req.body.page.slice(0, 120) : undefined,
      app: typeof req.body?.app === 'string' ? req.body.app.slice(0, 60) : undefined
    };
    try {
      res.status(201).json({ ticket: await openTicket(user, business, input, context) });
    } catch (error) {
      handle(error, res);
    }
  })
);

router.post(
  '/:id/messages',
  wrap(async (req: AuthenticatedRequest, res) => {
    const [user, business] = await Promise.all([findOne<User>('users', req.userId!), currentBusiness(req.userId!)]);
    if (!user || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const text = ticketText(req.body?.text);
    if (text.length < 2) return res.status(400).json({ message: 'Escreva a mensagem.' });
    try {
      res.json({ ticket: await addTicketMessage(String(req.params.id), 'store', user, text, business.id) });
    } catch (error) {
      handle(error, res);
    }
  })
);

router.post(
  '/:id/seen',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    await markTicketSeen(String(req.params.id), business.id);
    res.json({ ok: true });
  })
);

export default router;
