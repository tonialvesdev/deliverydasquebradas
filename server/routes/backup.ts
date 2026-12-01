import { staffOf } from '../services/equipeInterna';
import { createWriteStream, rmSync } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, type Response } from 'express';
import type { Business } from '../../src/types';
import { backupExtension, InvalidBackupError, readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { isLocalMachineRequest } from '../middleware/requireLocalMachine';
import {
  createManualBackup,
  exportBackup,
  listBackups,
  readBackupSettings,
  restoreFromBackup,
  restoreFromFile,
  setExtraDirectory,
  uploadPath,
  type RestoreResult
} from '../services/backups';
import { publishLiveEvent } from '../services/liveEvents';
import { wrap } from '../utils/asyncHandler';
import { hasPermission } from '../services/team';
import { saoPauloDay } from '../../src/utils/orderStatus';

const router = Router();

/** Maior arquivo aceito na restauração (o banco guarda as fotos do cardápio). */
export const MAX_RESTORE_BYTES = 1024 * 1024 * 1024;

/**
 * Copiar e restaurar mexem no banco de todas as lojas: valem no computador onde o
 * sistema está instalado (versão desktop) ou para o administrador (servidor).
 *
 * "Este computador" só vale fora de um servidor de produção (app desktop, launcher ou
 * desenvolvimento): atrás de um proxy que não repassa o IP do visitante, toda requisição
 * da internet chega como se viesse do próprio servidor, e qualquer dono de loja baixaria
 * ou substituiria o banco de todas as lojas.
 */
const localMachineAllowed = () =>
  process.env.DELIVERYDQ_COMPUTADOR_LOCAL === '1' || process.env.NODE_ENV !== 'production';

const requireBackupAccess = wrap(async (req: AuthenticatedRequest, res, next) => {
  if (localMachineAllowed() && isLocalMachineRequest(req) && (await hasPermission(req.userId!, 'team'))) return next();
  // Administrador do sistema, com a verificação em duas etapas ligada (restaurar troca o banco de todas as lojas).
  if ((await staffOf(req.userId!)).areas.includes('staff')) return next();
  res.status(403).json({
    message: 'Disponível só no computador onde o Delivery das Quebradas está instalado ou para o administrador do sistema.'
  });
});

router.use(requireAuth, requireBackupAccess);

function refuse(res: Response, error: unknown) {
  if (error instanceof InvalidBackupError) {
    res.status(400).json({ message: error.message });
    return true;
  }
  return false;
}

/** Os painéis abertos (PDV, notificações) de todas as lojas buscam os dados de novo. */
async function announceRestore(result: RestoreResult) {
  const businesses = await readCollection<Business>('businesses').catch(() => []);
  businesses.forEach((business) => publishLiveEvent(business.id, 'orders'));
  return result;
}

router.get('/', (_req, res) => {
  res.json({ backups: listBackups(), settings: readBackupSettings() });
});

router.post(
  '/',
  wrap(async (_req, res) => {
    res.status(201).json({ backup: await createManualBackup() });
  })
);

router.get(
  '/download',
  wrap(async (_req, res, next) => {
    const file = await exportBackup();
    // .db no SQLite; .json.gz (exportação lógica) no Postgres.
    const name = `deliverydq-backup-${saoPauloDay(new Date())}${backupExtension()}`;
    res.download(file, name, (error) => {
      rmSync(file, { force: true });
      if (error && !res.headersSent) next(error);
    });
  })
);

router.post(
  '/restore',
  wrap(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    try {
      res.json(await announceRestore(await restoreFromBackup(name)));
    } catch (error) {
      if (!refuse(res, error)) throw error;
    }
  })
);

/** Restaura um arquivo .db (ou .json.gz, no Postgres) enviado pelo navegador (corpo binário, sem JSON). */
router.post(
  '/restore/upload',
  wrap(async (req, res) => {
    const declared = Number(req.header('content-length'));
    if (declared > MAX_RESTORE_BYTES)
      return res.status(413).json({ message: 'Arquivo grande demais para uma cópia do Delivery das Quebradas.' });

    const file = uploadPath();
    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        done(
          received > MAX_RESTORE_BYTES
            ? new InvalidBackupError('Arquivo grande demais para uma cópia do Delivery das Quebradas.')
            : null,
          chunk
        );
      }
    });
    try {
      await pipeline(req, limit, createWriteStream(file));
      if (received === 0) throw new InvalidBackupError('Escolha um arquivo de cópia de segurança.');
      res.json(await announceRestore(await restoreFromFile(file)));
    } catch (error) {
      if (!refuse(res, error)) throw error;
    } finally {
      rmSync(file, { force: true });
    }
  })
);

router.put('/settings', (req, res) => {
  const extraDirectory = typeof req.body?.extraDirectory === 'string' ? req.body.extraDirectory : '';
  try {
    res.json({ settings: setExtraDirectory(extraDirectory) });
  } catch (error) {
    if (!refuse(res, error)) throw error;
  }
});

export default router;
