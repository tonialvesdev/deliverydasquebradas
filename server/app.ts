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
import { ensureDemoAccount } from './services/demoAccount';

/** Prepara os dados locais que precisam existir antes de aceitar requisições. */
export async function initializeApplication() {
  await ensureDemoAccount();
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use('/api/whatsapp/webhook', whatsappWebhookRoutes);
  app.use('/api/meta/webhook', metaWebhookRoutes);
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

  const webDirectory = process.env.MAISPEDIDO_WEB_DIR?.trim();
  const webIndex = webDirectory ? path.join(webDirectory, 'index.html') : '';
  if (webDirectory && existsSync(webIndex)) {
    app.use(express.static(webDirectory, { index: false, maxAge: '1d' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(webIndex);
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
