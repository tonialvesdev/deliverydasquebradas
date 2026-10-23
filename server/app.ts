import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import authRoutes from './routes/auth';
import dashboardRoutes from './routes/dashboard';
import businessRoutes from './routes/businesses';
import demoRoutes from './routes/demo';
import accessRoutes from './routes/access';
import whatsappRoutes from './routes/whatsapp';
import whatsappWebhookRoutes from './routes/whatsappWebhook';
import profileRoutes from './routes/profile';
import metaRoutes from './routes/meta';
import metaWebhookRoutes from './routes/metaWebhook';
import geocodingRoutes from './routes/geocoding';
import storefrontRoutes from './routes/storefront';
import runtimeRoutes from './routes/runtime';
import backupRoutes from './routes/backup';
import couponRoutes from './routes/coupons';
import courierRoutes from './routes/couriers';
import { runDailyBackup } from './services/backups';
import { ensureDemoAccount } from './services/demoAccount';

const DAILY_BACKUP_CHECK_MS = 60 * 60 * 1000;
let dailyBackupTimer: NodeJS.Timeout | undefined;

function dailyBackup() {
  try {
    // Uma cópia por dia, guardando as 7 últimas. Falhar aqui não pode impedir o sistema de abrir.
    runDailyBackup();
  } catch (error) {
    console.warn('[maispedido] não foi possível criar a cópia de segurança:', (error as Error).message);
  }
}

/** Prepara os dados locais que precisam existir antes de aceitar requisições. */
export async function initializeApplication() {
  await ensureDemoAccount();
  dailyBackup();
  // O PDV costuma ficar aberto dias seguidos: confere de hora em hora se o dia virou.
  dailyBackupTimer ??= setInterval(dailyBackup, DAILY_BACKUP_CHECK_MS);
  dailyBackupTimer.unref();
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use('/api/whatsapp/webhook', whatsappWebhookRoutes);
  app.use('/api/meta/webhook', metaWebhookRoutes);
  // Fotos do catálogo são enviadas em data URL; somente esta rota autenticada
  // recebe um limite maior. As rotas públicas continuam limitadas a 2 MB.
  app.use('/api/storefront/catalog', express.json({ limit: '25mb' }));
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/businesses', businessRoutes);
  app.use('/api/demo', demoRoutes);
  app.use('/api/access', accessRoutes);
  app.use('/api/whatsapp', whatsappRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/meta', metaRoutes);
  app.use('/api/geocoding', geocodingRoutes);
  app.use('/api/storefront', storefrontRoutes);
  app.use('/api/runtime', runtimeRoutes);
  app.use('/api/backup', backupRoutes);
  app.use('/api/coupons', couponRoutes);
  app.use('/api/couriers', courierRoutes);

  const webDirectory = process.env.MAISPEDIDO_WEB_DIR?.trim();
  const webIndex = webDirectory ? path.join(webDirectory, 'index.html') : '';
  if (webDirectory && existsSync(webIndex)) {
    app.use(express.static(webDirectory, { index: false, maxAge: '1d' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(webIndex);
    });
  } else if (process.env.NODE_ENV !== 'production') {
    // Se alguém abrir pela porta da API durante o desenvolvimento (por QR
    // antigo ou endereço digitado), encaminha para o servidor da interface.
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const hostname = req.hostname;
      if (!/^[a-z\d.:-]+$/i.test(hostname)) return next();
      const clientPort = Number(process.env.MAISPEDIDO_DEV_CLIENT_PORT) || 5173;
      res.redirect(307, `http://${hostname}:${clientPort}${req.originalUrl}`);
    });
  }

  app.use((_req, res) => res.status(404).json({ message: 'Rota não encontrada.' }));
  app.use((error: Error & { status?: number; statusCode?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const clientError = error.status ?? error.statusCode;
    if (typeof clientError === 'number' && clientError >= 400 && clientError < 500) {
      res.status(clientError).json({ message: 'Requisição inválida.' });
      return;
    }
    console.error('[maispedido] erro na API:', error);
    res.status(500).json({ message: 'Não foi possível concluir a operação. Tente novamente.' });
  });
  return app;
}
