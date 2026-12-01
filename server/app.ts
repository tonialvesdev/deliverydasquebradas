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
import printingRoutes from './routes/printing';
import whatsappRoutes from './routes/whatsapp';
import whatsappWebhookRoutes from './routes/whatsappWebhook';
import profileRoutes from './routes/profile';
import metaRoutes from './routes/meta';
import metaWebhookRoutes from './routes/metaWebhook';
import geocodingRoutes from './routes/geocoding';
import storefrontRoutes, { startOrderEffectsWorker } from './routes/storefront';
import runtimeRoutes from './routes/runtime';
import backupRoutes from './routes/backup';
import couponRoutes from './routes/coupons';
import courierRoutes from './routes/couriers';
import crmRoutes from './routes/crm';
import storeRoutes from './routes/lojas';
import retentionRoutes from './routes/retention';
import { runDailyBackup } from './services/backups';
import { ensureDemoAccount } from './services/demoAccount';
import { ensureAdmins } from './services/admins';
import { retomarConexoesWeb } from './services/whatsappWeb';
import { startSystemMonitor } from './services/monitorSistema';
import teamRoutes from './routes/team';
import billingRoutes from './routes/billing';
import cashRoutes from './routes/cash';
import attendantRoutes from './routes/atendente';
import promotionRoutes from './routes/promotions';
import errorRoutes from './routes/errors';
import fiscalRoutes from './routes/fiscal';
import menuImportRoutes from './routes/importarCardapio';
import { storefrontPage, storefrontPreviewImage } from './routes/previaLink';
import { securityHeaders, webCacheHeaders } from './security/headers';
import stockRoutes from './routes/stock';
import activityRoutes from './routes/activity';
import statusNoticeRoutes from './routes/statusNotices';
import autoReplyRoutes from './routes/respostasAutomaticas';
import firstStepsRoutes from './routes/primeirosPassos';
import staffRoutes from './routes/equipeInterna';
import supportRoutes from './routes/chamados';
import paymentRoutes from './routes/payments';
import ifoodRoutes from './routes/ifood';
import marketplaceRoutes from './routes/marketplace';
import chatRoutes from './routes/chat';
import gestorRoutes from './routes/gestor';
import automationRoutes from './routes/automations';
import aiAgentRoutes from './routes/aiAgents';
import storeContactRoutes from './routes/contatosLoja';
import { startOwnerReports } from './services/gestorDante';
import { startAttendantWorker } from './services/atendenteFila';
import { startAutomationWorker } from './services/automations';
import { startPaymentWorker } from './services/pagamentosPendentes';
import { startDataRetentionWorker } from './services/retencaoDados';
import { startMonthlyResultsWorker } from './services/historicoMensal';
import { startPlanReminderWorker } from './services/lembretesPlano';
import { startIfoodWorker } from './services/ifood/service';
import securityRoutes from './routes/security';
import privacyRoutes from './routes/privacy';
import { installProcessErrorHandlers, reportServerError } from './services/errorReports';

const DAILY_BACKUP_CHECK_MS = 60 * 60 * 1000;
let dailyBackupTimer: NodeJS.Timeout | undefined;

function dailyBackup() {
  // Uma cópia por dia, guardando as 7 últimas. Falhar aqui não pode impedir o sistema de abrir.
  // Em segundo plano: no Postgres a cópia é uma exportação que pode levar alguns segundos.
  runDailyBackup().catch((error) =>
    console.warn('[deliverydq] não foi possível criar a cópia de segurança:', (error as Error).message)
  );
}

/** Prepara os dados locais que precisam existir antes de aceitar requisições. */
export async function initializeApplication() {
  installProcessErrorHandlers();
  await ensureDemoAccount();
  await ensureAdmins();
  dailyBackup();
  // O PDV costuma ficar aberto dias seguidos: confere de hora em hora se o dia virou.
  dailyBackupTimer ??= setInterval(dailyBackup, DAILY_BACKUP_CHECK_MS);
  dailyBackupTimer.unref();
  // Pedidos do iFood: polling a cada 30 s para as lojas vinculadas (desliga com IFOOD_POLLING=0).
  try {
    if (startIfoodWorker()) console.log('[deliverydq] integração iFood ligada (polling a cada 30 s).');
  } catch (error) {
    console.warn('[deliverydq] não foi possível iniciar a integração iFood:', (error as Error).message);
  }
  // Automações do CRM: confere a cada minuto o que está na hora de enviar (desliga com AUTOMATIONS=0).
  if (startAutomationWorker()) console.log('[deliverydq] automações do CRM ligadas (verificação a cada minuto).');
  // Atendente de IA: responde as conversas da fila, inclusive as que ficaram para trás num reinício.
  if (startAttendantWorker()) console.log('[deliverydq] fila do atendente de IA ligada.');
  // Pedidos gravados que não terminaram as etapas seguintes (servidor caiu no meio ou algo falhou).
  startOrderEffectsWorker();
  // Pix automático: expira no provedor em 5 minutos, oferece outro e cancela o pedido sem pagamento.
  startPaymentWorker();
  // Dante no WhatsApp do responsável: resumo do dia ao fechar a loja e aviso de cada pedido cancelado.
  startOwnerReports();
  // LGPD: apaga o que passou do tempo de guarda (conversas, checkouts abandonados) e mascara CPF nas mensagens.
  startDataRetentionWorker();
  // Painel de Assinaturas: guarda de hora em hora o resultado do mês e fecha o mês que acabou (só na nuvem).
  startMonthlyResultsWorker();
  // Lojista: lembrete de vencimento do teste e do plano, 3 dias antes e no dia (com a cobrança dos planos ligada).
  startPlanReminderWorker();
  // Monitor: anota a cada minuto que está no ar e, depois de uma queda, avisa os administradores (só na nuvem).
  void startSystemMonitor().catch((error) =>
    console.warn('[deliverydq] não foi possível ligar o monitor do sistema:', (error as Error).message)
  );
  // WhatsApp Web (QR Code ou número): as lojas conectadas voltam sozinhas, com a sessão salva (desliga com WHATSAPP_WEB=0).
  if (process.env.WHATSAPP_WEB?.trim() !== '0')
    void retomarConexoesWeb().catch((error) =>
      console.warn('[deliverydq] não foi possível reconectar o WhatsApp Web:', (error as Error).message)
    );
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Atrás de um proxy (Nginx, Cloudflare, Render…), o IP real vem no X-Forwarded-For.
  // Sem isto, todos os visitantes pareceriam o mesmo IP e o limite de tentativas valeria para todos juntos.
  const trustProxy = process.env.TRUST_PROXY?.trim();
  if (trustProxy)
    app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? true : trustProxy);
  // Com PUBLIC_APP_URL (ou CORS_ORIGINS) definido, só o próprio sistema chama a API pelo navegador.
  const allowedOrigins = (process.env.CORS_ORIGINS || process.env.PUBLIC_APP_URL || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
  app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
  // Caminho absoluto: o Express não entrega arquivos por caminho relativo (ex.: DELIVERYDQ_WEB_DIR=./dist).
  const webDirectory = process.env.DELIVERYDQ_WEB_DIR?.trim()
    ? path.resolve(process.env.DELIVERYDQ_WEB_DIR.trim())
    : '';
  const webIndex = webDirectory ? path.join(webDirectory, 'index.html') : '';
  const hasWeb = Boolean(webDirectory) && existsSync(webIndex);
  app.use(securityHeaders(hasWeb ? webIndex : undefined));
  app.use('/api/whatsapp/webhook', whatsappWebhookRoutes);
  app.use('/api/meta/webhook', metaWebhookRoutes);
  // Fotos do catálogo são enviadas em data URL; somente esta rota autenticada
  // recebe um limite maior. As rotas públicas continuam limitadas a 2 MB.
  app.use('/api/storefront/catalog', express.json({ limit: '25mb' }));
  // O gestor de cardápio salva produtos (com as fotos) e categorias juntos: mesmo limite do /catalog.
  app.use('/api/storefront/menu', express.json({ limit: '25mb' }));
  app.use(express.json({ limit: '2mb' }));
  // Saúde do servidor: o app desktop confere o endereço da nuvem por aqui, e serve para monitor de disponibilidade.
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      app: 'deliverydq',
      version: process.env.DELIVERYDQ_RELEASE || process.env.npm_package_version || ''
    });
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/businesses', businessRoutes);
  app.use('/api/demo', demoRoutes);
  app.use('/api/access', accessRoutes);
  app.use('/api/whatsapp', whatsappRoutes);
  app.use('/api/printing', printingRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/meta', metaRoutes);
  app.use('/api/geocoding', geocodingRoutes);
  // Importar cardápio com IA: antes do roteador da loja, e dentro do limite de 25 MB do catálogo (fotos do cardápio em base64).
  app.use('/api/storefront/catalog/ai-import', menuImportRoutes);
  app.use('/api/storefront', storefrontRoutes);
  app.use('/api/runtime', runtimeRoutes);
  app.use('/api/backup', backupRoutes);
  app.use('/api/coupons', couponRoutes);
  app.use('/api/couriers', courierRoutes);
  app.use('/api/crm', crmRoutes);
  app.use('/api/stores', storeRoutes);
  app.use('/api/retention', retentionRoutes);
  app.use('/api/team', teamRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/cash', cashRoutes);
  app.use('/api/ai-attendant', attendantRoutes);
  app.use('/api/promotions', promotionRoutes);
  app.use('/api/errors', errorRoutes);
  app.use('/api/fiscal', fiscalRoutes);
  app.use('/api/stock', stockRoutes);
  app.use('/api/activity', activityRoutes);
  app.use('/api/status-notices', statusNoticeRoutes);
  app.use('/api/auto-replies', autoReplyRoutes);
  app.use('/api/first-steps', firstStepsRoutes);
  app.use('/api/admin', staffRoutes);
  app.use('/api/support', supportRoutes);
  // Pagamentos online da loja (Pix automático, maquininha, webhooks dos gateways).
  app.use('/api/payments', paymentRoutes);
  app.use('/api/ifood', ifoodRoutes);
  app.use('/api/marketplace', marketplaceRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/gestor', gestorRoutes);
  app.use('/api/automations', automationRoutes);
  app.use('/api/ai-agents', aiAgentRoutes);
  app.use('/api/store-contacts', storeContactRoutes);
  app.use('/api/security', securityRoutes);
  app.use('/api/privacy', privacyRoutes);

  // Instalador e atualizações do app desktop (o electron-updater busca /downloads/desktop/latest.yml).
  // O latest.yml não pode ficar em cache: é ele que diz qual é a versão mais nova.
  const downloadsDirectory = path.resolve(process.env.DELIVERYDQ_DOWNLOADS_DIR?.trim() || 'downloads');
  if (existsSync(downloadsDirectory)) {
    app.use(
      '/downloads',
      express.static(downloadsDirectory, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, file) => {
          if (file.endsWith('.yml')) res.setHeader('Cache-Control', 'no-cache');
        }
      })
    );
  }

  if (hasWeb) {
    // Cardápio público: o mesmo index.html, mas com a prévia do link (WhatsApp, redes) da loja.
    app.get('/pedido/:slug/imagem', storefrontPreviewImage);
    app.get('/pedido/:slug', storefrontPage(webIndex));
    // sw.js e HTML sempre conferidos com o servidor (é por eles que o navegador descobre a versão nova);
    // /assets tem hash no nome e fica em cache por um ano.
    app.use(express.static(webDirectory, { index: false, maxAge: '1d', setHeaders: webCacheHeaders }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(webIndex);
    });
  } else if (process.env.NODE_ENV !== 'production') {
    // Se alguém abrir pela porta da API durante o desenvolvimento (por QR
    // antigo ou endereço digitado), encaminha para o servidor da interface.
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const hostname = req.hostname;
      if (!/^[a-z\d.:-]+$/i.test(hostname)) return next();
      const clientPort = Number(process.env.DELIVERYDQ_DEV_CLIENT_PORT) || 5173;
      res.redirect(307, `http://${hostname}:${clientPort}${req.originalUrl}`);
    });
  }

  app.use((_req, res) => res.status(404).json({ message: 'Rota não encontrada.' }));
  app.use(
    (error: Error & { status?: number; statusCode?: number }, req: Request, res: Response, _next: NextFunction) => {
      const clientError = error.status ?? error.statusCode;
      if (typeof clientError === 'number' && clientError >= 400 && clientError < 500) {
        res.status(clientError).json({ message: 'Requisição inválida.' });
        return;
      }
      console.error('[deliverydq] erro na API:', error);
      void reportServerError(error, `${req.method} ${req.path}`);
      res.status(500).json({ message: 'Não foi possível concluir a operação. Tente novamente.' });
    }
  );
  return app;
}
