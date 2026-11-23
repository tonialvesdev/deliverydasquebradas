import { timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Response } from 'express';
import type { User } from '../../src/types';
import { AttemptLimiter } from '../auth/attempts';
import { findOne } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { deleteErrorReports, listErrorReports, reportError, sanitizeErrorInput } from '../services/errorReports';
import { errorSourcesFor } from '../../src/config/equipeInterna';
import { staffOf } from '../services/equipeInterna';
import { wrap } from '../utils/asyncHandler';

/** Erros enviados pelo navegador e por outras instalações, e a lista para o administrador. */
const router = Router();

// A rota é pública (o cardápio do cliente final também manda erro): freia quem mandar em laço.
const perIp = new AttemptLimiter(30, 10 * 60_000);
const perInstallation = new AttemptLimiter(200, 10 * 60_000);

router.post(
  '/',
  wrap(async (req, res) => {
    const key = req.ip ?? 'desconhecido';
    if (perIp.blockedFor(key)) return res.status(204).end();
    perIp.record(key);
    // Do navegador não aceita "origin": esse campo identifica outra instalação, e só vem pela rota com chave.
    const input = sanitizeErrorInput({ ...req.body, origin: undefined }, 'client');
    if (!input || input.source === 'server') return res.status(204).end();
    await reportError(input);
    res.status(204).end();
  })
);

const sameKey = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Servidor central: recebe os erros que as instalações repassam (ERROR_REPORT_FORWARD_URL). */
router.post(
  '/ingest',
  wrap(async (req, res) => {
    const expected = process.env.ERROR_INGEST_KEY?.trim();
    if (!expected || !sameKey(req.header('x-error-report-key') ?? '', expected))
      return res.status(403).json({ message: 'Chave inválida.' });
    const input = sanitizeErrorInput(req.body, 'desktop');
    if (!input) return res.status(400).json({ message: 'Erro inválido.' });
    const origin = input.origin || req.ip || 'instalação';
    // A chave vai dentro do instalador (dá para extrair): o limite conta pelo IP, que quem envia não escolhe,
    // e não pela "origem" do corpo (trocar a origem a cada envio escaparia do limite).
    const limitKey = req.ip || origin;
    if (perInstallation.blockedFor(limitKey)) return res.status(204).end();
    perInstallation.record(limitKey);
    await reportError({ ...input, origin });
    res.status(204).end();
  })
);

/** Administrador vê todos os erros; dev frontend, os do navegador e do app; dev backend, os do servidor. */
async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const sources = errorSourcesFor((await staffOf(req.userId!)).areas);
  if (!sources.length) return res.status(403).json({ message: 'Sua função não tem acesso aos erros do sistema.' });
  res.locals.sources = sources;
  next();
}

router.get(
  '/',
  requireAuth,
  wrap(requireAdmin),
  wrap(async (_req, res) => {
    const sources = res.locals.sources as string[];
    res.json((await listErrorReports()).filter((report) => sources.includes(report.source)));
  })
);

router.delete(
  '/',
  requireAuth,
  wrap(requireAdmin),
  wrap(async (_req, res) => {
    res.json({ removed: (await deleteErrorReports(undefined, res.locals.sources)) ?? 0 });
  })
);

router.delete(
  '/:id',
  requireAuth,
  wrap(requireAdmin),
  wrap(async (req, res) => {
    const removed = await deleteErrorReports(String(req.params.id), res.locals.sources);
    if (!removed) return res.status(404).json({ message: 'Registro não encontrado.' });
    res.json({ removed });
  })
);

export default router;
