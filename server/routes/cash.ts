import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { StorefrontOrder, User } from '../../src/types';
import { cashSummary, parseAmount, type CashMovement, type CashSession } from '../../src/utils/caixa';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { hasPermission, requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { recordActivity } from '../services/activity';
import { activityDetails, brl } from '../../src/utils/atividades';

/**
 * Controle de caixa: quem atende abre o caixa com o troco, lança sangrias e reforços
 * e fecha contando o dinheiro. O histórico dos fechamentos fica para quem vê relatórios.
 */
const router = Router();
router.use(requireAuth, requirePermission('orders'));

const COLLECTION = 'cash-sessions';
const HISTORY_LIMIT = 30;
const MAX_MOVEMENTS = 200;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

async function context(req: AuthenticatedRequest) {
  const business = await currentBusiness(req.userId!);
  const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
  return { business, userName: user?.name?.trim() || 'Equipe' };
}

const withSummary = (session: CashSession, orders: StorefrontOrder[]) => ({
  ...session,
  summary: cashSummary(session, orders)
});

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [sessions, orders] = await Promise.all([
      readCollectionBy<CashSession>(COLLECTION, 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    const current = sessions.find((session) => !session.closedAt);
    const history = (await hasPermission(req.userId!, 'reports'))
      ? sessions
          .filter((session) => session.closedAt)
          .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
          .slice(0, HISTORY_LIMIT)
          .map((session) => withSummary(session, orders))
      : [];
    res.json({ current: current ? withSummary(current, orders) : null, history });
  })
);

router.post(
  '/open',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business, userName } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const openingAmount = parseAmount(req.body?.openingAmount ?? 0);
    if (Number.isNaN(openingAmount))
      return res.status(400).json({ message: 'Informe o valor do troco (ex.: 100,00).' });
    const opened = await mutateCollection<CashSession, CashSession | null>(COLLECTION, (sessions) => {
      if (sessions.some((session) => session.businessId === business.id && !session.closedAt))
        return { items: sessions, result: null };
      const session: CashSession = {
        id: randomUUID(),
        businessId: business.id,
        openedAt: new Date().toISOString(),
        openedBy: userName,
        openingAmount,
        movements: []
      };
      return { items: [...sessions, session], result: session };
    });
    if (!opened) return res.status(409).json({ message: 'O caixa já está aberto.' });
    await recordActivity(req, 'cash.open', `Troco inicial ${brl(opened.openingAmount)}`);
    res.status(201).json(withSummary(opened, []));
  })
);

router.post(
  '/movements',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business, userName } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const type = req.body?.type === 'deposit' ? 'deposit' : req.body?.type === 'withdrawal' ? 'withdrawal' : null;
    const amount = parseAmount(req.body?.amount);
    const note = text(req.body?.note, 120);
    if (!type) return res.status(400).json({ message: 'Escolha sangria ou reforço.' });
    if (Number.isNaN(amount) || amount <= 0)
      return res.status(400).json({ message: 'Informe um valor maior que zero.' });
    if (type === 'withdrawal' && !note)
      return res.status(400).json({ message: 'Diga o motivo da sangria (ex.: depósito no banco, pagamento do gás).' });
    const outcome = await mutateCollection<CashSession, CashSession | 'full'>(COLLECTION, (sessions) => {
      const index = sessions.findIndex((session) => session.businessId === business.id && !session.closedAt);
      if (index < 0) return null;
      if (sessions[index].movements.length >= MAX_MOVEMENTS) return { items: sessions, result: 'full' };
      const movement: CashMovement = {
        id: randomUUID(),
        type,
        amount,
        note,
        at: new Date().toISOString(),
        by: userName
      };
      const next = [...sessions];
      next[index] = { ...sessions[index], movements: [...sessions[index].movements, movement] };
      return { items: next, result: next[index] };
    });
    if (!outcome) return res.status(409).json({ message: 'Abra o caixa antes de lançar sangria ou reforço.' });
    if (outcome === 'full')
      return res.status(400).json({ message: 'Limite de lançamentos neste caixa. Feche e abra um novo.' });
    await recordActivity(
      req,
      type === 'withdrawal' ? 'cash.withdrawal' : 'cash.deposit',
      activityDetails(brl(amount), note)
    );
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.status(201).json(withSummary(outcome, orders));
  })
);

router.post(
  '/close',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business, userName } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const countedCash = parseAmount(req.body?.countedCash);
    if (Number.isNaN(countedCash))
      return res.status(400).json({ message: 'Informe quanto dinheiro tem na gaveta (pode ser 0).' });
    const closed = await mutateCollection<CashSession, CashSession>(COLLECTION, (sessions) => {
      const index = sessions.findIndex((session) => session.businessId === business.id && !session.closedAt);
      if (index < 0) return null;
      const next = [...sessions];
      next[index] = {
        ...sessions[index],
        closedAt: new Date().toISOString(),
        closedBy: userName,
        countedCash,
        closingNote: text(req.body?.note, 300) || undefined
      };
      return { items: next, result: next[index] };
    });
    if (!closed) return res.status(409).json({ message: 'O caixa não está aberto.' });
    await recordActivity(req, 'cash.close', `Dinheiro contado ${brl(countedCash)}`);
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.json(withSummary(closed, orders));
  })
);

export default router;
