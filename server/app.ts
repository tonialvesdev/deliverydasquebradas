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
import profileRoutes from './routes/profile';
import geocodingRoutes from './routes/geocoding';
import storefrontRoutes, { startOrderEffectsWorker } from './routes/storefront';
import runtimeRoutes from './routes/runtime';
import backupRoutes from './routes/backup';
import courierRoutes from './routes/couriers';
import storeRoutes from './routes/lojas';
import { runDailyBackup } from './services/backups';
import { ensureDemoAccount } from './services/demoAccount';
import { ensureAdmins } from './services/admins';
import { startSystemMonitor } from './services/monitorSistema';
import teamRoutes from './routes/team';
import billingRoutes from './routes/billing';
import errorRoutes from './routes/errors';
import { storefrontPage, storefrontPreviewImage } from './routes/previaLink';
import { securityHeaders, webCacheHeaders } from './security/headers';
import staffRoutes from './routes/equipeInterna';
import supportRoutes from './routes/chamados';
import ifoodRoutes from './routes/ifood';
import marketplaceRoutes from './routes/marketplace';
import chatRoutes from './routes/chat';
import gestorRoutes from './routes/gestor';
import { startDataRetentionWorker } from './services/retencaoDados';
import { startMonthlyResultsWorker } from './services/historicoMensal';
import { iniciarLimpezaDosCadastros } from './services/redeEntregadores';
import { startPlanReminderWorker } from './services/lembretesPlano';
import { startIfoodWorker } from './services/ifood/service';
import securityRoutes from './routes/security';
import privacyRoutes from './routes/privacy';
import contatoRoutes from './routes/contato';
import contaClienteRoutes from './routes/contaCliente';
import repassesRoutes from './routes/repasses';
import freteRedeRoutes from './routes/freteRede';
import redeRoutes from './routes/rede';
import redeLojaRoutes from './routes/redeLoja';
import { iniciarChamadaAutomatica } from './services/despachoRede';
import redeChatRoutes from './routes/redeChat';
import redeAdminRoutes, { documentoPeloLink } from './routes/redeAdmin';

/** Link pessoal do motoboy de uma loja (/entregador/código): fica no app principal, não no app da rede. */
const LINK_DO_MOTOBOY = /^\/entregador\/[A-Za-z0-9_-]{20,64}\/?$/;
import { installProcessErrorHandlers, reportServerError } from './services/errorReports';
import { multiRangeFiles } from './services/multiRange';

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
  // Pedidos gravados que não terminaram as etapas seguintes (servidor caiu no meio ou algo falhou).
  startOrderEffectsWorker();
  // LGPD: apaga o que passou do tempo de guarda (conversas, checkouts abandonados) e mascara CPF nas mensagens.
  startDataRetentionWorker();
  // Painel de Assinaturas: guarda de hora em hora o resultado do mês e fecha o mês que acabou (só na nuvem).
  startMonthlyResultsWorker();
  iniciarLimpezaDosCadastros();
  // Lojista: lembrete de vencimento do teste e do plano, 3 dias antes e no dia (com a cobrança dos planos ligada).
  startPlanReminderWorker();
  // Monitor: anota a cada minuto que está no ar e, depois de uma queda, avisa os administradores (só na nuvem).
  void startSystemMonitor().catch((error) =>
    console.warn('[deliverydq] não foi possível ligar o monitor do sistema:', (error as Error).message)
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
  // Os apps Android (cliente e entregador) levam as telas dentro do .apk, servidas em https://app.ddq: dali eles
  // chamam a API do servidor. A sessão vai no cabeçalho (não em cookie), então liberar esta origem é seguro.
  if (allowedOrigins.length) allowedOrigins.push('https://app.ddq');
  app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
  // Caminho absoluto: o Express não entrega arquivos por caminho relativo (ex.: DELIVERYDQ_WEB_DIR=./dist).
  const webDirectory = process.env.DELIVERYDQ_WEB_DIR?.trim()
    ? path.resolve(process.env.DELIVERYDQ_WEB_DIR.trim())
    : '';
  const webIndex = webDirectory ? path.join(webDirectory, 'index.html') : '';
  const hasWeb = Boolean(webDirectory) && existsSync(webIndex);
  app.use(securityHeaders(hasWeb ? webIndex : undefined));
  // Fotos do catálogo são enviadas em data URL; somente esta rota autenticada
  // recebe um limite maior. As rotas públicas continuam limitadas a 2 MB.
  app.use('/api/storefront/catalog', express.json({ limit: '25mb' }));
  // O gestor de cardápio salva produtos (com as fotos) e categorias juntos: mesmo limite do /catalog.
  app.use('/api/storefront/menu', express.json({ limit: '25mb' }));
  // Fotos dos documentos do entregador da rede (uma por vez, já reduzidas no celular).
  app.use('/api/rede/eu/documentos', express.json({ limit: '8mb' }));
  // Foto do local quando o cliente não atende (mesmo tamanho das fotos de documento).
  app.use('/api/rede/trabalho/entrega/ausente/foto', express.json({ limit: '8mb' }));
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
  app.use('/api/printing', printingRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/geocoding', geocodingRoutes);
  app.use('/api/storefront', storefrontRoutes);
  app.use('/api/runtime', runtimeRoutes);
  app.use('/api/backup', backupRoutes);
  app.use('/api/couriers', courierRoutes);
  app.use('/api/stores', storeRoutes);
  app.use('/api/team', teamRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/errors', errorRoutes);
  app.use('/api/rede', redeRoutes);
  app.use('/api/rede-loja', redeLojaRoutes);
  // Pedido de entrega em preparo chama o entregador da rede sozinho (a loja pode desligar).
  iniciarChamadaAutomatica();
  app.use('/api/rede-chat', redeChatRoutes);
  app.use('/api/rede-docs', documentoPeloLink);
  app.use('/api/admin/rede', redeAdminRoutes);
  app.use('/api/admin/repasses', repassesRoutes);
  app.use('/api/admin/frete-rede', freteRedeRoutes);
  app.use('/api/admin', staffRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/ifood', ifoodRoutes);
  app.use('/api/marketplace', marketplaceRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/gestor', gestorRoutes);
  app.use('/api/security', securityRoutes);
  app.use('/api/privacy', privacyRoutes);
  app.use('/api/contato', contatoRoutes);
  app.use('/api/cliente', contaClienteRoutes);

  // Instalador e atualizações do app desktop (o electron-updater busca /downloads/desktop/latest.yml).
  // O latest.yml não pode ficar em cache: é ele que diz qual é a versão mais nova.
  const downloadsDirectory = path.resolve(process.env.DELIVERYDQ_DOWNLOADS_DIR?.trim() || 'downloads');
  if (existsSync(downloadsDirectory)) {
    // Vários pedaços numa resposta: o atualizador baixa só o que mudou do instalador.
    app.use('/downloads', multiRangeFiles(downloadsDirectory));
    app.use(
      '/downloads',
      express.static(downloadsDirectory, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, file) => {
          // Os .apk têm nome fixo (o botão de baixar sempre aponta para eles) e o versao.json de cada app diz qual é
          // a versão mais nova (o aviso "atualize o app" lê ele): nenhum dos dois pode ficar em cache.
          if (file.endsWith('.yml') || file.endsWith('.apk') || file.endsWith('.json'))
            res.setHeader('Cache-Control', 'no-cache');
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
    // Apps separados do gestor, cada um com o seu pacote: a Central DDQ (equipe) e o app do entregador da rede.
    // O antigo /admin virou a Central. /entregador/<código longo> continua sendo o link do motoboy de cada loja.
    const outroApp = (arquivo: string) => (_req: express.Request, res: express.Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(webDirectory, arquivo));
    };
    app.get('/admin', (_req, res) => res.redirect(301, '/central'));
    if (existsSync(path.join(webDirectory, 'central.html')))
      app.get(['/central', '/central/*'], outroApp('central.html'));
    if (existsSync(path.join(webDirectory, 'entregador.html')))
      app.get(['/entregador', '/entregador/*'], (req, res, next) =>
        LINK_DO_MOTOBOY.test(req.path) ? next() : outroApp('entregador.html')(req, res)
      );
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
