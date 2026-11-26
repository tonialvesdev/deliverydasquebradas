import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireFeature } from '../services/access';
import { currentBusiness } from '../services/currentBusiness';
import {
  claimNextPrint,
  markOrderPrinted,
  printSettingsFor,
  recentPrintJobs,
  reportPrintResult,
  retryPrint,
  cancelPrint,
  savePrintSettings
} from '../services/printQueue';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';

/** Comandas automáticas: configuração, fila que o app desktop consome e resultado de cada impressão. */
const router = Router();
router.use(requireAuth, requireFeature('operations'));

const stationOf = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 64) : '');

router.get(
  '/settings',
  requirePermission('orders', 'kitchen', 'settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const {
      enabled,
      sources,
      logo = '',
      mode = 'single',
      sectors = [],
      fullCopy = true
    } = await printSettingsFor(business.id);
    res.json({ enabled, sources, logo, mode, sectors, fullCopy });
  })
);

router.put(
  '/settings',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const saved = await savePrintSettings(business.id, req.body);
    if (!saved) return res.status(400).json({ message: 'Use uma imagem PNG, JPG ou WebP de até 300 KB para a logo.' });
    const { enabled, sources, logo = '', mode = 'single', sectors = [], fullCopy = true } = saved;
    res.json({ enabled, sources, logo, mode, sectors, fullCopy });
  })
);

router.get(
  '/jobs',
  requirePermission('orders', 'kitchen', 'settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    // A tela Fila de impressão pede mais (até 100); o resto do sistema usa as 30 mais recentes.
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    res.json(await recentPrintJobs(business.id, limit));
  })
);

router.post(
  '/jobs/claim',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const stationId = stationOf(req.body?.stationId);
    if (!stationId) return res.status(400).json({ message: 'Computador de impressão não identificado.' });
    res.json(await claimNextPrint(business.id, stationId));
  })
);

router.post(
  '/jobs/:id/result',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const problem = typeof req.body?.problem === 'string' && req.body.problem.trim() ? req.body.problem : null;
    const updated = await reportPrintResult(
      business.id,
      String(req.params.id),
      stationOf(req.body?.stationId),
      problem
    );
    // 409: a reserva venceu e outro computador pode ter assumido. O computador só segue para a próxima.
    if (!updated) return res.status(409).json({ message: 'Esta comanda não está mais com este computador.' });
    res.json(updated);
  })
);

router.post(
  '/jobs/:id/retry',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const updated = await retryPrint(business.id, String(req.params.id));
    if (!updated) return res.status(409).json({ message: 'Esta comanda já está na fila.' });
    res.json(updated);
  })
);

router.post(
  '/jobs/:id/cancel',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const updated = await cancelPrint(business.id, String(req.params.id));
    // Já saiu da fila: o computador pegou e está imprimindo (ou acabou de imprimir).
    if (!updated)
      return res
        .status(409)
        .json({ message: 'Esta comanda já está saindo na impressora e não dá mais para cancelar.' });
    res.json(updated);
  })
);

/** Comanda impressa à mão pelo botão do pedido: a próxima sai marcada como reimpressão, e a automática não repete. */
router.post(
  '/orders/:id/printed',
  requirePermission('orders', 'kitchen'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const updated = await markOrderPrinted(business.id, String(req.params.id));
    if (!updated) return res.status(404).json({ message: 'Pedido não encontrado.' });
    res.json({ printedAt: updated.printedAt });
  })
);

export default router;
