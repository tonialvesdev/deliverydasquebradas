const {
  app,
  BaseWindow,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  WebContentsView,
  dialog,
  ipcMain,
  session,
  shell
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Pasta de dados alternativa (testes e desenvolvimento), para não misturar com o app instalado.
if (process.env.DELIVERYDQ_USER_DATA_DIR) app.setPath('userData', process.env.DELIVERYDQ_USER_DATA_DIR);

/** Altura da barra de título no estilo do Windows 11 (desktop/titlebar.html). */
const TITLEBAR_HEIGHT = 32;

let mainWindow = null;
let titleView = null;
let appView = null;
let localServer = null;
let tray = null;
let connectionWindow = null;
/** Atualização baixada, esperando o app fechar (ou o clique em "Reiniciar e atualizar"). */
let updateReady = null;
let autoUpdater = null;
/** Só "Sair" (bandeja) ou o desligamento do Windows encerram de verdade; fechar a janela esconde. */
let quitting = false;
let trayHintShown = false;

const iconPath = () => path.join(app.getAppPath(), 'launcher', 'deliverydq.ico');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Padrões gravados no build (scripts/build-desktop.mjs): endereço da nuvem, das atualizações e chave dos erros. */
const buildConfig = readJson(path.join(__dirname, 'config.json'), {});
const connectionFile = () => path.join(app.getPath('userData'), 'conexao.json');

const PRIVATE_HOST =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * Endereço do servidor, só a origem (https://host[:porta]). HTTP só na rede da loja
 * (servidor em outro computador do restaurante); pela internet, só HTTPS.
 */
function serverOrigin(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol === 'https:' || (url.protocol === 'http:' && PRIVATE_HOST.test(url.hostname))) return url.origin;
  } catch {
    /* endereço inválido */
  }
  return '';
}

const defaultCloudUrl = () => serverOrigin(process.env.DELIVERYDQ_CLOUD_URL || buildConfig.cloudUrl);

/**
 * Instalador dos clientes: gerado com o endereço do servidor, sempre abre nele. O modo "só neste computador" fica de
 * fora, porque nele cada computador teria um banco separado, e os dados se perderiam junto com a máquina.
 */
const managedCloudUrl = () => serverOrigin(buildConfig.cloudUrl);

/** Escolha deste computador; sem escolha salva, usa a nuvem do build (se houver) ou o modo local de sempre. */
function loadConnection() {
  const managed = managedCloudUrl();
  if (managed) return { mode: 'cloud', cloudUrl: managed };
  const saved = readJson(connectionFile(), null);
  // lan: o servidor local aceita os celulares e tablets do Wi-Fi da loja. Desligado, só este computador acessa.
  if (saved?.mode === 'local')
    return { mode: 'local', cloudUrl: serverOrigin(saved.cloudUrl) || defaultCloudUrl(), lan: saved.lan === true };
  if (saved?.mode === 'cloud' && serverOrigin(saved.cloudUrl))
    return { mode: 'cloud', cloudUrl: serverOrigin(saved.cloudUrl) };
  const cloudUrl = defaultCloudUrl();
  return cloudUrl ? { mode: 'cloud', cloudUrl } : { mode: 'local', cloudUrl: '', lan: false };
}

const sameOrigin = (url, origin) => {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
};

/** Erro do próprio app desktop (fora da tela): vai para o servidor central, se configurado. */
function reportMainError(error) {
  const base = loadConnection().cloudUrl;
  if (!base || !buildConfig.errorReportKey) return;
  const value = error instanceof Error ? error : new Error(String(error));
  void fetch(base + '/api/errors/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-error-report-key': buildConfig.errorReportKey },
    body: JSON.stringify({
      source: 'desktop',
      message: value.message || value.name,
      stack: value.stack,
      release: app.getVersion(),
      origin: ('desktop ' + (process.env.COMPUTERNAME || '')).trim()
    }),
    signal: AbortSignal.timeout(8000)
  }).catch(() => undefined);
}

function buildTrayMenu() {
  if (!tray) return;
  const connection = loadConnection();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir Delivery das Quebradas', click: showWindow },
      ...(managedCloudUrl()
        ? []
        : [
            {
              label: connection.mode === 'cloud' ? 'Conexão: na nuvem…' : 'Conexão: só este computador…',
              click: openConnectionWindow
            }
          ]),
      ...(updateReady
        ? [{ label: 'Reiniciar e atualizar (versão ' + updateReady + ')', click: installUpdate }]
        : updateOffered && !updateDownloading
          ? [{ label: 'Atualizar para a versão ' + updateOffered + '…', click: () => void offerUpdate() }]
          : []),
      { label: 'Verificar atualizações…', enabled: !updateDownloading, click: () => void checkUpdatesNow() },
      { label: `Versão ${app.getVersion()}`, enabled: false },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => {
          quitting = true;
          app.quit();
        }
      }
    ])
  );
}

/**
 * Comanda da atualização (src/components/AtualizacaoDesktop.tsx): o app manda o andamento para a tela do
 * sistema, que desenha a comanda com o tema da loja. Baixando e instalando ficam guardados para quem recarregar a
 * tela; "pronto" e "erro" são avisos de uma vez só (recarregar a página depois não mostra de novo).
 */
let updateState = null;
let showSystemTab = null;
const pendingUpdateFile = () => path.join(app.getPath('userData'), 'atualizacao-pendente.json');
const avisoDeUmaVez = (state) => state?.phase === 'done' || state?.phase === 'error';

function sendUpdateState(state) {
  // Só traz a tela do sistema para a frente quando a etapa muda: o progresso do download chega várias vezes por
  // segundo e não pode tirar a pessoa da aba do WhatsApp a cada vez.
  const novaEtapa = state && state.phase !== updateState?.phase;
  const entregue = Boolean(appView && !appView.webContents.isDestroyed());
  if (novaEtapa && showSystemTab) showSystemTab();
  if (entregue) appView.webContents.send('atualizacao:estado', state);
  updateState = avisoDeUmaVez(state) && entregue ? null : state;
}

/** O estado para a tela que acabou de abrir; "pronto" e "erro" saem daqui uma vez só. */
function takeUpdateState() {
  const state = updateState;
  if (avisoDeUmaVez(state)) updateState = null;
  return state;
}

/** Ao abrir: se a atualização pedida terminou (já é a versão nova), a comanda mostra tudo marcado. */
function checkFinishedUpdate() {
  const pending = readJson(pendingUpdateFile(), null);
  if (!pending) return;
  try {
    fs.rmSync(pendingUpdateFile(), { force: true });
  } catch {
    /* sem problema: o aviso só aparece uma vez por versão */
  }
  if (pending.version && pending.version === app.getVersion())
    updateState = { phase: 'done', version: app.getVersion(), current: pending.current };
}

function installUpdate() {
  if (!autoUpdater || !updateReady) return;
  try {
    fs.writeFileSync(pendingUpdateFile(), JSON.stringify({ version: updateReady, current: app.getVersion() }));
  } catch {
    /* sem o arquivo, a comanda só não aparece marcada depois de abrir */
  }
  quitting = true;
  // Instala sem as telas do instalador e abre o Delivery das Quebradas de novo, já na versão nova.
  autoUpdater.quitAndInstall(true, true);
}

/**
 * Atualização (electron-updater, instalador NSIS). Ao abrir, o app confere se há versão nova e
 * pergunta: "Atualizar agora" baixa (com o progresso na barra de tarefas) e reinicia já na versão
 * nova; "Depois" não baixa nada e a pergunta volta na próxima abertura (ou pelo ícone perto do
 * relógio). Enquanto o app fica aberto, confere de novo a cada 6 horas. A versão portátil não se
 * atualiza (não tem instalador): baixe a nova versão manualmente.
 */
let updateOffered = null;
let updateDownloading = false;

function setupAutoUpdate() {
  const connection = loadConnection();
  const feed = String(
    process.env.DELIVERYDQ_UPDATE_URL ||
      buildConfig.updateUrl ||
      (connection.cloudUrl ? connection.cloudUrl + '/downloads/desktop' : '')
  )
    .trim()
    .replace(/\/$/, '');
  if (!app.isPackaged || !feed || process.env.PORTABLE_EXECUTABLE_DIR || autoUpdater) return;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }
  autoUpdater.setFeedURL({ provider: 'generic', url: feed });
  // Só baixa depois que a loja aceita. Quem escolhe "Depois" não instala nada ao fechar.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on('error', (error) => {
    console.warn('[deliverydq] atualização:', error?.message || error);
    if (!updateDownloading) return;
    updateDownloading = false;
    setUpdateProgress(-1);
    if (appView && !appView.webContents.isDestroyed()) {
      sendUpdateState({
        phase: 'error',
        version: updateOffered || '',
        current: app.getVersion(),
        message:
          'Não foi possível baixar a atualização. Confira a internet. O Delivery das Quebradas pergunta de novo na próxima vez que abrir.'
      });
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed())
      void dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Atualização',
        message: 'Não foi possível baixar a atualização.',
        detail: 'Confira a internet. O Delivery das Quebradas vai perguntar de novo na próxima vez que abrir.',
        buttons: ['OK'],
        noLink: true
      });
  });
  autoUpdater.on('update-available', (info) => {
    updateOffered = info?.version || 'nova';
    buildTrayMenu();
    void offerUpdate();
  });
  autoUpdater.on('download-progress', (progress) => {
    setUpdateProgress((progress?.percent || 0) / 100);
    sendUpdateState({
      phase: 'downloading',
      version: updateOffered || '',
      current: app.getVersion(),
      percent: progress?.percent || 0,
      transferred: progress?.transferred || 0,
      total: progress?.total || 0
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = info?.version || updateOffered || 'nova';
    updateDownloading = false;
    setUpdateProgress(-1);
    buildTrayMenu();
    // A comanda mostra "Instalar" correndo um instante antes de o app fechar para instalar.
    sendUpdateState({
      phase: 'installing',
      version: updateReady,
      current: app.getVersion(),
      percent: 100,
      transferred: updateState?.total || 0,
      total: updateState?.total || 0
    });
    setTimeout(installUpdate, 1800);
  });
  const check = () => {
    if (!updateDownloading && !updateReady) autoUpdater.checkForUpdates().catch(() => undefined);
  };
  // Logo depois de abrir (a janela já está na tela) e a cada 6 horas.
  setTimeout(check, 4_000).unref?.();
  setInterval(check, 6 * 60 * 60 * 1000).unref?.();
}

/**
 * "Verificar atualizações" (bandeja e menu da conta no sistema). Diferente da verificação automática, sempre
 * responde: oferece a versão nova, avisa que já está na mais nova ou que não foi possível verificar.
 */
let checkingNow = false;
async function checkUpdatesNow() {
  const aviso = (type, message, detail) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) showWindow();
      return dialog.showMessageBox(mainWindow, {
        type,
        title: 'Atualizações',
        message,
        detail,
        buttons: ['OK'],
        noLink: true
      });
    }
  };
  if (!autoUpdater) {
    await aviso(
      'info',
      `Você está na versão ${app.getVersion()}.`,
      'Esta cópia do Delivery das Quebradas não se atualiza sozinha (versão portátil ou de teste). Baixe a versão nova em deliverydasquebradas.maispedidoai.tech/download.'
    );
    return { status: 'unavailable', current: app.getVersion() };
  }
  if (updateReady) {
    installUpdate();
    return { status: 'installing', version: updateReady, current: app.getVersion() };
  }
  if (updateDownloading) {
    await aviso('info', 'A atualização já está sendo baixada.', 'O Delivery das Quebradas reinicia sozinho quando terminar.');
    return { status: 'downloading', version: updateOffered, current: app.getVersion() };
  }
  if (checkingNow) return { status: 'checking', current: app.getVersion() };
  checkingNow = true;
  try {
    const result = await autoUpdater.checkForUpdates();
    const latest = result?.updateInfo?.version;
    const available = result?.isUpdateAvailable ?? (latest ? latest !== app.getVersion() : false);
    if (available) {
      updateOffered = latest || updateOffered || 'nova';
      buildTrayMenu();
      // O evento "update-available" também pergunta; offerUpdate só mostra uma pergunta por vez.
      void offerUpdate();
      return { status: 'available', version: updateOffered, current: app.getVersion() };
    }
    await aviso('info', 'O Delivery das Quebradas está atualizado.', `Você já está na versão mais nova (${app.getVersion()}).`);
    return { status: 'latest', current: app.getVersion() };
  } catch (error) {
    console.warn('[deliverydq] atualização:', error?.message || error);
    await aviso('warning', 'Não foi possível verificar agora.', 'Confira a internet e tente de novo.');
    return { status: 'error', current: app.getVersion() };
  } finally {
    checkingNow = false;
  }
}

/** Barra de progresso no ícone da barra de tarefas (-1 tira a barra). */
function setUpdateProgress(value) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(value);
}

let offering = false;

/** Pergunta se a loja quer atualizar agora. Uma pergunta por vez, sempre com a janela à vista. */
async function offerUpdate() {
  if (offering || updateDownloading || updateReady || !updateOffered || !autoUpdater) return;
  offering = true;
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) showWindow();
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Atualização disponível',
      message: `Nova versão do Delivery das Quebradas: ${updateOffered}`,
      detail:
        `Você está na versão ${app.getVersion()}. Ao atualizar, o Delivery das Quebradas baixa a versão nova e ` +
        'reinicia sozinho em cerca de um minuto. Pedidos e configurações continuam como estão.',
      buttons: ['Atualizar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    if (response !== 0) return;
    updateDownloading = true;
    setUpdateProgress(2);
    sendUpdateState({ phase: 'downloading', version: updateOffered, current: app.getVersion(), percent: 0 });
    if (Notification.isSupported() && !mainWindow.isVisible())
      new Notification({
        title: 'Baixando a atualização',
        body: `A versão ${updateOffered} está sendo baixada. O Delivery das Quebradas reinicia sozinho quando terminar.`
      }).show();
    await autoUpdater.downloadUpdate();
  } catch (error) {
    console.warn('[deliverydq] atualização:', error?.message || error);
  } finally {
    offering = false;
  }
}

/** Confere se o endereço responde como um servidor do Delivery das Quebradas. */
async function checkServer(origin) {
  try {
    const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(8000) });
    const body = await response.json().catch(() => null);
    return response.ok && body?.app === 'deliverydq' ? '' : 'Esse endereço não parece ser um servidor do Delivery das Quebradas.';
  } catch {
    return 'Não foi possível falar com esse endereço. Confira se está certo e se há internet.';
  }
}

function openConnectionWindow() {
  if (managedCloudUrl()) return;
  if (connectionWindow && !connectionWindow.isDestroyed()) {
    connectionWindow.focus();
    return;
  }
  connectionWindow = new BrowserWindow({
    title: 'Conexão do Delivery das Quebradas',
    width: 560,
    height: 600,
    resizable: false,
    minimizable: false,
    maximizable: false,
    icon: iconPath(),
    autoHideMenuBar: true,
    backgroundColor: '#f5f4f3',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'conexao-preload.cjs'),
      devTools: !app.isPackaged
    }
  });
  connectionWindow.setMenu(null);
  connectionWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  connectionWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  connectionWindow.on('closed', () => {
    connectionWindow = null;
  });
  void connectionWindow.loadFile(path.join(__dirname, 'conexao.html'));
}

const fromConnectionWindow = (event) =>
  Boolean(connectionWindow) && !connectionWindow.isDestroyed() && event.sender.id === connectionWindow.webContents.id;

ipcMain.handle('conexao:ler', (event) => (fromConnectionWindow(event) ? loadConnection() : null));
ipcMain.handle('conexao:salvar', async (event, escolha) => {
  if (!fromConnectionWindow(event) || managedCloudUrl()) return { ok: false, message: 'Pedido inválido.' };
  const mode = escolha?.mode === 'cloud' ? 'cloud' : 'local';
  const cloudUrl = serverOrigin(escolha?.cloudUrl);
  if (mode === 'cloud') {
    if (!cloudUrl) return { ok: false, message: 'Informe o endereço completo, começando com https://.' };
    const problem = await checkServer(cloudUrl);
    if (problem) return { ok: false, message: problem };
  }
  try {
    fs.mkdirSync(path.dirname(connectionFile()), { recursive: true });
    fs.writeFileSync(
      connectionFile(),
      JSON.stringify(
        { mode, cloudUrl: cloudUrl || loadConnection().cloudUrl, lan: mode === 'local' && escolha?.lan === true },
        null,
        2
      )
    );
  } catch (error) {
    return {
      ok: false,
      message: 'Não foi possível salvar: ' + (error instanceof Error ? error.message : String(error))
    };
  }
  quitting = true;
  app.relaunch();
  app.exit(0);
  return { ok: true };
});

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/**
 * Ícone na bandeja do Windows (perto do relógio). Fechar a janela só a esconde:
 * o servidor local, os avisos de pedido e a impressão continuam funcionando.
 */
function createTray() {
  tray = new Tray(iconPath());
  tray.setToolTip('Delivery das Quebradas');
  buildTrayMenu();
  tray.on('click', showWindow);
  tray.on('balloon-click', showWindow);
}

function configurePrivateStorage(connection) {
  const privateRoot = path.join(app.getPath('userData'), 'private');
  const dataDirectory = path.join(privateRoot, 'data');
  fs.mkdirSync(dataDirectory, { recursive: true });
  process.env.NODE_ENV = 'production';
  process.env.DELIVERYDQ_DATA_DIR = dataDirectory;
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = path.join(privateRoot, 'session-secret');
  process.env.DELIVERYDQ_WEB_DIR = path.join(app.getAppPath(), 'dist');
  // O instalador não traz conta de demonstração: o banco nasce vazio. Só com DELIVERYDQ_DEMO_SEED_FILE já definida
  // no computador (a máquina de quem desenvolve) a conta é criada.
  delete process.env.HABILITAR_DEMO;
  process.env.DELIVERYDQ_LAN_TEST_ENABLED = connection.lan ? 'true' : 'false';
  // A senha da demonstração é pública: com a rede liberada, ela só entra deste computador.
  process.env.DELIVERYDQ_DEMO_SOMENTE_LOCAL = '1';
  // Cópias de segurança pelo próprio computador da loja (server/routes/backup.ts).
  process.env.DELIVERYDQ_COMPUTADOR_LOCAL = '1';
  delete process.env.MOSTRAR_CREDENCIAIS_DEMO;
  delete process.env.DEMO_EMAIL;
  process.env.DELIVERYDQ_RELEASE = app.getVersion();
  // Erros do servidor local seguem para o servidor central, quando o build tem um.
  if (connection.cloudUrl && buildConfig.errorReportKey) {
    process.env.ERROR_REPORT_FORWARD_URL = connection.cloudUrl + '/api/errors/ingest';
    process.env.ERROR_REPORT_KEY = buildConfig.errorReportKey;
    process.env.DELIVERYDQ_INSTALLATION_NAME = ('desktop ' + (process.env.COMPUTERNAME || '')).trim();
  }
}

async function startLocalApplication(connection) {
  configurePrivateStorage(connection);
  const { createApp, initializeApplication } = require('./server.cjs');
  await initializeApplication();
  const expressApp = createApp();
  await new Promise((resolve, reject) => {
    localServer = expressApp.listen(0, connection.lan ? '0.0.0.0' : '127.0.0.1', resolve);
    localServer.once('error', reject);
  });
  const address = localServer.address();
  if (!address || typeof address === 'string') throw new Error('Não foi possível iniciar o serviço local.');
  return `http://127.0.0.1:${address.port}`;
}

/**
 * A janela não tem moldura do sistema: em cima fica a nossa barra no estilo do Windows 11
 * (titlebar.html), com as cores do tema do sistema, e logo abaixo o sistema. São duas áreas separadas, então o
 * sistema continua com a altura e a rolagem de sempre.
 */
/**
 * Endereço da conversa no WhatsApp Web para um link de WhatsApp (wa.me, api.whatsapp.com, whatsapp://),
 * mantendo o número e a mensagem. Outros endereços: null.
 */
function conversaWhatsApp(url) {
  let endereco;
  try {
    endereco = new URL(url);
  } catch {
    return null;
  }
  const host = endereco.hostname.replace(/^www\./, '');
  let phone = '';
  if (endereco.protocol === 'whatsapp:') phone = endereco.searchParams.get('phone') || '';
  else if (!/^https?:$/.test(endereco.protocol)) return null;
  else if (host === 'wa.me') phone = endereco.pathname.replace(/\D/g, '');
  else if (host === 'api.whatsapp.com' || (host === 'web.whatsapp.com' && endereco.pathname.startsWith('/send')))
    phone = endereco.searchParams.get('phone') || '';
  else return null;
  // Montado à mão: com encodeURIComponent os espaços viram %20 (o "+" do URLSearchParams pode chegar literal).
  const partes = [];
  phone = phone.replace(/\D/g, '');
  if (phone) partes.push(`phone=${phone}`);
  const texto = endereco.searchParams.get('text');
  if (texto) partes.push(`text=${encodeURIComponent(texto)}`);
  return `https://web.whatsapp.com/send${partes.length ? `?${partes.join('&')}` : ''}`;
}

/** Abre um link de WhatsApp na aba do app (definido quando a janela existe). Devolve se era link de WhatsApp. */
let linkWhatsApp = () => false;

async function createWindow() {
  // Na nuvem, o servidor local nem sobe: os dados vêm do servidor central e a impressão continua por aqui.
  const connection = loadConnection();
  const appOrigin = connection.mode === 'cloud' ? connection.cloudUrl : await startLocalApplication(connection);
  const isMac = process.platform === 'darwin';
  mainWindow = new BaseWindow({
    title: 'Delivery das Quebradas',
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#f5f4f3',
    icon: iconPath(),
    // No Mac, os botões são os do próprio sistema, posicionados dentro da nossa barra.
    ...(isMac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 12, y: 9 } } : {})
  });

  const secure = { contextIsolation: true, nodeIntegration: false, sandbox: true };
  titleView = new WebContentsView({
    webPreferences: { ...secure, preload: path.join(__dirname, 'titlebar-preload.cjs'), devTools: !app.isPackaged }
  });
  appView = new WebContentsView({
    webPreferences: {
      ...secure,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'app-preload.cjs'),
      devTools: !app.isPackaged
    }
  });
  mainWindow.contentView.addChildView(titleView);
  mainWindow.contentView.addChildView(appView);

  // Aba WhatsApp: o WhatsApp Web dentro do app, numa área do mesmo tamanho do sistema (criada na primeira vez).
  let whatsappView = null;
  let abaAtiva = 'sistema';
  let naoLidas = 0;
  // Painel ao lado do WhatsApp (robô e PDV compacto): aberto ou recolhido numa faixa estreita.
  const PAINEL_ABERTO = 380;
  const PAINEL_FECHADO = 56;
  const preferenciaPainel = path.join(app.getPath('userData'), 'painel-whatsapp.json');
  let painelView = null;
  let painelAberto = readJson(preferenciaPainel, { aberto: true }).aberto !== false;
  let conversaAberta = '';
  const layout = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const { width, height } = mainWindow.getContentBounds();
    const area = { x: 0, y: TITLEBAR_HEIGHT, width, height: Math.max(0, height - TITLEBAR_HEIGHT) };
    titleView.setBounds({ x: 0, y: 0, width, height: TITLEBAR_HEIGHT });
    appView.setBounds(area);
    const painel = painelView && abaAtiva === 'whatsapp' ? (painelAberto ? PAINEL_ABERTO : PAINEL_FECHADO) : 0;
    if (whatsappView) whatsappView.setBounds({ ...area, width: Math.max(0, width - painel) });
    if (painelView)
      painelView.setBounds({ x: Math.max(0, width - painel), y: area.y, width: painel, height: area.height });
  };
  layout();
  mainWindow.on('resize', layout);

  // Estado da janela para a barra: botão verde (maximizar/restaurar) e aparência sem foco.
  const sendState = () => {
    if (!mainWindow || mainWindow.isDestroyed() || titleView.webContents.isDestroyed()) return;
    titleView.webContents.send('janela:estado', {
      maximizada: mainWindow.isMaximized(),
      focada: mainWindow.isFocused()
    });
  };
  ['maximize', 'unmaximize', 'focus', 'blur', 'restore'].forEach((event) => mainWindow.on(event, sendState));
  titleView.webContents.on('did-finish-load', sendState);

  // Comandos aceitos só da barra de título; o tema, só do sistema.
  const fromTitle = (event) => Boolean(titleView) && event.sender.id === titleView.webContents.id;
  ipcMain.on('janela:minimizar', (event) => {
    if (fromTitle(event)) mainWindow.minimize();
  });
  ipcMain.on('janela:alternar-maximizar', (event) => {
    if (!fromTitle(event)) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('janela:fechar', (event) => {
    if (fromTitle(event)) mainWindow.close();
  });
  ipcMain.on('janela:tema', (event, tema) => {
    if (!appView || !titleView || event.sender.id !== appView.webContents.id || titleView.webContents.isDestroyed())
      return;
    titleView.webContents.send('janela:tema', tema === 'dark' ? 'dark' : 'light');
    // O fundo da própria janela acompanha o tema (é ele que aparece ao redimensionar ou em qualquer fresta).
    const fundo = tema === 'dark' ? '#101010' : '#f5f4f3';
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(fundo);
    appView.setBackgroundColor(fundo);
  });
  const fromApp = (event) => Boolean(appView) && event.sender.id === appView.webContents.id;

  /**
   * WhatsApp Web dentro do app, como no navegador: sessão própria e guardada (não precisa ler o QR Code
   * toda vez), avisos do Windows de mensagem nova e links abertos no navegador. O sistema continua
   * rodando por trás (pedidos, sons e impressão não param quando a aba WhatsApp está à vista).
   */
  const WHATSAPP_URL = 'https://web.whatsapp.com/';
  const marcaWhatsApp = path.join(app.getPath('userData'), 'whatsapp-aba.json');
  const avisarAba = () => {
    if (titleView && !titleView.webContents.isDestroyed())
      titleView.webContents.send('janela:aba-estado', { aba: abaAtiva, naoLidas });
  };
  const criarWhatsApp = (urlInicial = WHATSAPP_URL) => {
    if (whatsappView || !mainWindow || mainWindow.isDestroyed()) return;
    const sessao = session.fromPartition('persist:whatsapp');
    // O WhatsApp Web só abre em navegadores que ele conhece: o app se apresenta como o Chrome do qual é feito.
    sessao.setUserAgent(
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`
    );
    // Avisos de mensagem, microfone (áudio) e copiar: o resto (câmera, localização…) fica negado.
    const permitidas = new Set(['notifications', 'media', 'clipboard-sanitized-write', 'fullscreen']);
    sessao.setPermissionRequestHandler((_conteudo, permissao, responder, detalhes) =>
      responder(permitidas.has(permissao) && (permissao !== 'media' || !(detalhes?.mediaTypes || []).includes('video')))
    );
    sessao.setPermissionCheckHandler((_conteudo, permissao) => permitidas.has(permissao));
    whatsappView = new WebContentsView({
      webPreferences: {
        session: sessao,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: true,
        preload: path.join(__dirname, 'whatsapp-preload.cjs')
      }
    });
    whatsappView.setBackgroundColor('#111b21');
    const conteudo = whatsappView.webContents;
    const abrirFora = (url) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    };
    conteudo.setWindowOpenHandler(({ url }) => {
      abrirFora(url);
      return { action: 'deny' };
    });
    conteudo.on('will-navigate', (event, url) => {
      if (url.startsWith(WHATSAPP_URL)) return;
      event.preventDefault();
      abrirFora(url);
    });
    // "(3) WhatsApp": o número de conversas não lidas aparece na aba.
    conteudo.on('page-title-updated', (_event, titulo) => {
      const contagem = Number(String(titulo).match(/^\((\d+)\)/)?.[1] || 0);
      if (contagem === naoLidas) return;
      naoLidas = contagem;
      avisarAba();
    });
    conteudo.on('before-input-event', (event, input) => {
      // F5 recarrega o WhatsApp; Ctrl+1 volta ao sistema.
      if (input.type !== 'keyDown') return;
      if (input.key === 'F5') {
        event.preventDefault();
        conteudo.reload();
      } else if (input.control && input.key === '1') {
        event.preventDefault();
        mostrarAba('sistema');
      }
    });
    whatsappView.setVisible(false);
    mainWindow.contentView.addChildView(whatsappView);
    layout();
    void conteudo.loadURL(urlInicial);
    // Da próxima vez, o WhatsApp já carrega ao abrir o app: chegam os avisos e a contagem de não lidas.
    try {
      fs.writeFileSync(marcaWhatsApp, JSON.stringify({ usado: true }));
    } catch {
      // sem a marca, o WhatsApp só carrega quando a aba for aberta
    }
  };
  /** Painel ao lado do WhatsApp: o próprio sistema, na rota compacta /painel-whatsapp (mesma sessão, já logado). */
  const criarPainel = () => {
    if (painelView || !mainWindow || mainWindow.isDestroyed()) return;
    painelView = new WebContentsView({
      webPreferences: {
        ...secure,
        backgroundThrottling: false,
        preload: path.join(__dirname, 'app-preload.cjs'),
        devTools: !app.isPackaged
      }
    });
    const conteudoPainel = painelView.webContents;
    conteudoPainel.setWindowOpenHandler(({ url }) => {
      if (linkWhatsApp(url)) return { action: 'deny' };
      if (/^https:\/\//i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    conteudoPainel.on('will-navigate', (event, url) => {
      if (!sameOrigin(url, appOrigin)) event.preventDefault();
    });
    painelView.setVisible(false);
    mainWindow.contentView.addChildView(painelView);
    void conteudoPainel.loadURL(new URL('/painel-whatsapp', appOrigin).toString());
  };
  const fromWhatsApp = (event) => Boolean(whatsappView) && event.sender.id === whatsappView.webContents.id;
  const fromPainel = (event) => Boolean(painelView) && event.sender.id === painelView.webContents.id;
  ipcMain.on('whatsapp:conversa', (event, dados) => {
    if (!fromWhatsApp(event)) return;
    conversaAberta = typeof dados?.nome === 'string' ? dados.nome.slice(0, 120) : '';
    if (painelView && !painelView.webContents.isDestroyed())
      painelView.webContents.send('painel:conversa', { nome: conversaAberta });
  });
  ipcMain.on('whatsapp:digitando', (event, dados) => {
    if (!fromWhatsApp(event) || !painelView || painelView.webContents.isDestroyed()) return;
    painelView.webContents.send('painel:digitando', {
      nome: typeof dados?.nome === 'string' ? dados.nome.slice(0, 120) : conversaAberta
    });
  });
  ipcMain.handle('painel:conversa-atual', (event) => (fromPainel(event) ? conversaAberta : ''));
  ipcMain.handle('painel:estado', (event) => (fromPainel(event) ? { aberto: painelAberto } : { aberto: true }));
  ipcMain.handle('painel:alternar', (event, aberto) => {
    if (!fromPainel(event)) return { aberto: painelAberto };
    painelAberto = typeof aberto === 'boolean' ? aberto : !painelAberto;
    try {
      fs.writeFileSync(preferenciaPainel, JSON.stringify({ aberto: painelAberto }));
    } catch {
      // a escolha vale só até fechar o app
    }
    layout();
    return { aberto: painelAberto };
  });
  // O painel pede para ver o pedido no sistema (aba principal).
  ipcMain.on('painel:abrir-sistema', (event, caminho) => {
    if (!fromPainel(event)) return;
    const destino = typeof caminho === 'string' && caminho.startsWith('/') ? caminho : '/dashboard';
    void appView.webContents.loadURL(new URL(destino, appOrigin).toString());
    mostrarAba('sistema');
  });

  const mostrarAba = (aba) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (aba === 'whatsapp') criarWhatsApp();
    abaAtiva = aba === 'whatsapp' && whatsappView ? 'whatsapp' : 'sistema';
    if (abaAtiva === 'whatsapp') criarPainel();
    if (whatsappView) whatsappView.setVisible(abaAtiva === 'whatsapp');
    if (painelView) painelView.setVisible(abaAtiva === 'whatsapp');
    layout();
    appView.setVisible(abaAtiva === 'sistema');
    (abaAtiva === 'whatsapp' ? whatsappView : appView).webContents.focus();
    avisarAba();
  };
  /**
   * Links de WhatsApp do sistema ("Chamar no WhatsApp", "Enviar link" do cardápio…) abrem a conversa na aba
   * WhatsApp do próprio app, com a mensagem já escrita, em vez de irem para o navegador.
   */
  const abrirConversa = (endereco) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!whatsappView) criarWhatsApp(endereco);
    else void whatsappView.webContents.loadURL(endereco);
    mostrarAba('whatsapp');
  };
  linkWhatsApp = (url) => {
    const conversa = conversaWhatsApp(url);
    if (!conversa) return false;
    abrirConversa(conversa);
    return true;
  };
  ipcMain.on('janela:aba', (event, aba) => {
    if (fromTitle(event)) mostrarAba(aba);
  });
  ipcMain.on('janela:recarregar-whatsapp', (event) => {
    if (fromTitle(event) && whatsappView) whatsappView.webContents.reload();
  });
  ipcMain.handle('sistema:verificar-atualizacoes', async (event) => {
    if (!fromApp(event)) return { status: 'error' };
    return checkUpdatesNow();
  });
  ipcMain.handle('sistema:versao', (event) => (fromApp(event) ? app.getVersion() : ''));
  ipcMain.handle('atualizacao:estado', (event) => (fromApp(event) ? takeUpdateState() : null));
  showSystemTab = () => mostrarAba('sistema');
  ipcMain.on('sistema:abrir-whatsapp', (event) => {
    if (fromApp(event)) mostrarAba('whatsapp');
  });
  titleView.webContents.on('did-finish-load', avisarAba);
  appView.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.key === '2') {
      event.preventDefault();
      mostrarAba('whatsapp');
    }
  });

  // Impressoras instaladas no computador, para escolher onde sai a comanda.
  ipcMain.handle('impressao:listar', async (event) => {
    if (!fromApp(event)) return [];
    const printers = await appView.webContents.getPrintersAsync();
    return printers.map((printer) => ({ name: printer.name, displayName: printer.displayName || printer.name }));
  });

  // Impressão direta (sem a janela de impressão): a comanda vai numa janela invisível, sem scripts.
  ipcMain.handle('impressao:imprimir', async (event, pedido) => {
    if (!fromApp(event) || !pedido || typeof pedido.html !== 'string' || pedido.html.length > 2_000_000)
      return { ok: false, message: 'Pedido de impressão inválido.' };
    const deviceName = typeof pedido.deviceName === 'string' && pedido.deviceName ? pedido.deviceName : undefined;
    const janela = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false }
    });
    try {
      await janela.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pedido.html)}`);
      return await new Promise((resolve) => {
        janela.webContents.print(
          { silent: true, printBackground: true, deviceName, margins: { marginType: 'none' } },
          (ok, motivo) => {
            resolve(
              ok
                ? { ok: true }
                : {
                    ok: false,
                    message: motivo ? `A impressora não imprimiu (${motivo}).` : 'A impressora não respondeu.'
                  }
            );
          }
        );
      });
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Não foi possível imprimir.' };
    } finally {
      setTimeout(() => {
        if (!janela.isDestroyed()) janela.destroy();
      }, 1500);
    }
  });

  // "Verificar impressora": impressoras do Windows, portas COM e térmicas USB sem driver, com a marca reconhecida.
  ipcMain.handle('impressao:verificar', async (event) => {
    if (!fromApp(event))
      return { printers: [], ports: [], usbWithoutPort: [], usbPrinterPorts: [], networkPrinters: [] };
    const [printers, dispositivos, rede] = await Promise.all([
      appView.webContents.getPrintersAsync().catch(() => []),
      dispositivosDeImpressao(),
      impressorasNaRede().catch(() => [])
    ]);
    return {
      printers: printers.map((printer) => ({
        name: printer.name,
        displayName: printer.displayName || printer.name,
        paper: (dispositivos.bobinas || {})[printer.name] ?? null
      })),
      ports: dispositivos.ports,
      usbWithoutPort: dispositivos.usbWithoutPort,
      usbPrinterPorts: dispositivos.usbPrinterPorts,
      networkPrinters: rede
    };
  });

  // Comanda direto na porta: desenhada como imagem (acentos e letras grandes saem iguais em qualquer
  // térmica), com corte e gaveta. A página fica numa janela invisível, com scripts bloqueados pela CSP.
  let filaDeImpressao = Promise.resolve();
  /**
   * Até quando cada impressora ainda está imprimindo a última comanda. A comanda e as folhas dos setores saem
   * seguidas: mandar a próxima com a anterior ainda no papel enche a memória das térmicas simples, que perdem
   * bytes e imprimem o resto como símbolos ("ÿÿÿÿ"). O teste da impressora, uma folha só, nunca mostrava isso.
   */
  const impressoraOcupadaAte = new Map();
  ipcMain.handle('impressao:imprimir-porta', (event, pedido) => {
    const vez = filaDeImpressao.then(() => imprimirNaPorta(event, pedido));
    filaDeImpressao = vez.catch(() => undefined);
    return vez;
  });
  const imprimirNaPorta = async (event, pedido) => {
    if (!fromApp(event) || !pedido || typeof pedido.html !== 'string' || pedido.html.length > 2_000_000)
      return { ok: false, message: 'Pedido de impressão inválido.' };
    const destino = String(pedido.port || '');
    const filaWindows = destino.startsWith('printer:') ? destino.slice(8).trim() : '';
    // Impressora de rede: "tcp:192.168.0.50:9100" (só endereços da rede local).
    const rede = destino.startsWith('tcp:') ? enderecoDeRede(destino.slice(4)) : null;
    const porta = filaWindows || rede ? '' : destino.toUpperCase();
    if (destino.startsWith('tcp:') && !rede)
      return {
        ok: false,
        message: 'Endereço da impressora de rede inválido (use o IP da rede local, ex.: 192.168.0.50).'
      };
    if (!rede && (filaWindows ? filaWindows.length > 200 : !/^COM\d{1,3}$/.test(porta)))
      return { ok: false, message: 'Escolha a porta da impressora.' };
    const largura = pedido.widthDots === 384 ? 384 : 576;
    try {
      const inicio = Date.now();
      const imagem = await desenharComanda(pedido.html, largura);
      const desenhada = Date.now();
      // Diagnóstico: guarda a imagem exata da comanda (só com a variável ligada).
      if (process.env.DELIVERYDQ_SALVAR_COMANDA)
        fs.writeFileSync(process.env.DELIVERYDQ_SALVAR_COMANDA, imagem.toPNG());
      const dados = comandoEscPos(imagem, {
        corte: ['esc-i', 'gs-v-0', 'gs-v-1', 'gs-v-66', 'esc-m', 'none'].includes(pedido.cut) ? pedido.cut : 'esc-i',
        gaveta: ['pin2', 'pin5'].includes(pedido.drawer) ? pedido.drawer : 'disabled',
        linhasExtras: Math.max(0, Math.min(10, Number(pedido.extraLines) || 0)),
        modo: pedido.modo === 'esc-star' ? 'esc-star' : 'gs-v-0',
        limpeza: !rede && !filaWindows
      });
      // Quando o papel termina cada pedaço da comanda, numa térmica lenta.
      const prazos = prazosDoEnvio(dados);
      const chave = rede ? `${rede.host}:${rede.port}` : filaWindows || porta;
      const espera = Math.min(30_000, (impressoraOcupadaAte.get(chave) ?? 0) - Date.now());
      if (espera > 0) await new Promise((resolve) => setTimeout(resolve, espera));
      const comeco = Date.now();
      let portaUsada = porta;
      if (rede) await escreverNaRede(rede, dados);
      else if (filaWindows) await escreverNaFilaDoWindows(filaWindows, dados);
      // Na porta, a comanda sai no tempo do papel.
      else portaUsada = await escreverNaPortaComRecuperacao(porta, dados, prazos);
      // A próxima folha espera esta sair do papel. Na porta, o envio acompanhou o papel e falta só o fim
      // (os últimos pedaços); na fila do Windows e na rede, o envio termina bem antes da impressão.
      const total = prazos[prazos.length - 1] ?? 0;
      const falta = rede || filaWindows ? comeco + total - Date.now() : total - (prazos[prazos.length - 4] ?? 0);
      impressoraOcupadaAte.set(chave, Date.now() + Math.max(0, falta) + 300);
      if (process.env.DELIVERYDQ_DEBUG_IMPRESSAO)
        console.log(
          `[impressao] desenho ${desenhada - inicio} ms, envio ${Date.now() - desenhada} ms, ${dados.length} bytes`
        );
      // A impressora voltou em outra porta (tirou e pôs o cabo em outra entrada): o sistema guarda a nova.
      return portaUsada !== porta ? { ok: true, port: portaUsada } : { ok: true };
    } catch (error) {
      return { ok: false, message: mensagemDaPorta(error, rede ? `impressora ${rede.host}` : filaWindows || porta) };
    }
  };

  // "Instalar impressora": cria a fila no Windows numa porta USB de impressora, com o driver genérico que já vem
  // no Windows (nada é baixado). O Windows pede a confirmação de administrador.
  ipcMain.handle('impressao:instalar', async (event, porta) => {
    if (!fromApp(event)) return { ok: false, message: 'Pedido inválido.' };
    const nome = String(porta || '').toUpperCase();
    if (!/^USB\d{3}$/.test(nome)) return { ok: false, message: 'Porta de impressora inválida.' };
    return instalarImpressoraGenerica(nome);
  });

  // Pasta extra das cópias de segurança: seletor nativo do Windows/Mac. Devolve '' se cancelar.
  ipcMain.handle('sistema:escolher-pasta', async (event) => {
    if (!fromApp(event)) return '';
    const escolha = await dialog.showOpenDialog(mainWindow, {
      title: 'Pasta para as cópias de segurança',
      properties: ['openDirectory', 'createDirectory']
    });
    return escolha.canceled ? '' : escolha.filePaths[0] || '';
  });

  // Pedido novo com a janela escondida ou minimizada: aviso do Windows; clicar abre o sistema.
  // "Chegou um pedido": aviso no canto do Windows, como o do WhatsApp, mesmo com o Delivery das Quebradas aberto na tela.
  ipcMain.on('sistema:avisar-pedido', (event, aviso) => {
    if (!fromApp(event) || !mainWindow) return;
    const detalhe = typeof aviso?.titulo === 'string' ? aviso.titulo.slice(0, 120) : '';
    const resumo = typeof aviso?.texto === 'string' ? aviso.texto.slice(0, 200) : '';
    const title = 'Chegou um pedido!';
    const body = [detalhe, resumo].filter(Boolean).join(' · ');
    if (Notification.isSupported()) {
      const notification = new Notification({ title, body, icon: iconPath() });
      notification.on('click', showWindow);
      notification.show();
    } else if (tray) tray.displayBalloon({ title, content: body || title, iconType: 'info' });
  });

  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown && tray) {
      trayHintShown = true;
      tray.displayBalloon({
        title: 'O Delivery das Quebradas continua aberto',
        content:
          'Pedidos, avisos e impressão seguem funcionando. Para encerrar, clique com o botão direito neste ícone e escolha Sair.',
        iconType: 'info'
      });
    }
  });

  const contents = appView.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (linkWhatsApp(url)) return { action: 'deny' };
    if (/^https:\/\//i.test(url) || sameOrigin(url, appOrigin)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (sameOrigin(url, appOrigin)) return;
    event.preventDefault();
    linkWhatsApp(url);
  });
  // Nuvem fora do alcance na abertura (e sem a cópia do service worker): tela de sem conexão.
  contents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
    if (!isMainFrame || connection.mode !== 'cloud' || code === -3 || !sameOrigin(url, appOrigin)) return;
    void contents.loadFile(path.join(__dirname, 'offline.html'), {
      query: { ...(managedCloudUrl() ? { gerenciado: '1' } : {}), url: appOrigin }
    });
  });
  ipcMain.on('sistema:abrir-conexao', (event) => {
    if (fromApp(event)) openConnectionWindow();
  });
  const lockApplicationZoom = () => {
    if (contents.isDestroyed()) return;
    contents.setZoomFactor(1);
    void contents.setVisualZoomLevelLimits(1, 1);
  };
  contents.on('did-finish-load', lockApplicationZoom);
  contents.on('zoom-changed', (event) => {
    event.preventDefault();
    lockApplicationZoom();
  });
  contents.on('before-input-event', (event, input) => {
    const zoomShortcut = (input.control || input.meta) && ['+', '-', '=', '0', 'Add', 'Subtract'].includes(input.key);
    if (zoomShortcut) event.preventDefault();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    titleView = null;
    appView = null;
    whatsappView = null;
  });
  // Quem já usou a aba WhatsApp: ela carrega por trás logo depois do sistema (avisos e não lidas).
  if (fs.existsSync(marcaWhatsApp)) setTimeout(criarWhatsApp, 5_000).unref?.();

  checkFinishedUpdate();
  await titleView.webContents.loadFile(path.join(__dirname, 'titlebar.html'));
  contents.once('did-finish-load', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });
  // O app é da loja: abre direto no painel (sem login, o painel leva à tela de entrar), não na página de vendas.
  await contents.loadURL(new URL('/dashboard', appOrigin).toString()).catch(() => undefined);
  setupAutoUpdate();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // Abrir o app de novo (atalho, menu Iniciar) mostra a janela que estava na bandeja.
  app.on('second-instance', showWindow);
  // Mesmo identificador do instalador (build.appId no package.json): é por ele que o Windows mostra o nome e o
  // ícone do Delivery das Quebradas nos avisos. Diferente, o aviso aparecia como "Electron".
  if (process.platform === 'win32') app.setAppUserModelId('com.deliverydq.desktop');
  process.on('uncaughtExceptionMonitor', reportMainError);
  app
    .whenReady()
    .then(() => {
      createTray();
      return createWindow();
    })
    .catch((error) => {
      reportMainError(error);
      dialog.showErrorBox(
        'Delivery das Quebradas',
        `Não foi possível iniciar o sistema.\n\n${error instanceof Error ? error.message : String(error)}`
      );
      app.quit();
    });
}

app.on('window-all-closed', () => {
  if (quitting) app.quit();
});
app.on('before-quit', () => {
  quitting = true;
  if (localServer) localServer.close();
});

/* ---------- impressão direta na porta (térmica ESC/POS sem driver) ---------- */

/** Fabricantes de térmicas pelo código USB (VID). */
const MARCAS_USB = {
  '0B1B': 'Bematech',
  '04B8': 'Epson',
  '20D1': 'Elgin',
  '0519': 'Star',
  1504: 'Bixolon',
  '0DD4': 'Custom',
  '154F': 'SNBC',
  '0FE6': 'Térmica genérica',
  '0416': 'Térmica genérica',
  '0483': 'Térmica genérica',
  '28E9': 'Térmica genérica',
  '1FC9': 'Térmica genérica'
};
const marcaUsb = (id) => {
  const vid = (String(id).match(/VID_([0-9A-F]{4})/i) || [])[1];
  return vid ? MARCAS_USB[vid.toUpperCase()] || '' : '';
};

/**
 * Portas COM (com a marca, quando é USB) e térmicas USB que o Windows viu mas não têm porta nem driver.
 * Usa o PowerShell do Windows (leitura apenas).
 */
function dispositivosDeImpressao() {
  if (process.platform !== 'win32')
    return Promise.resolve({ ports: [], usbWithoutPort: [], usbPrinterPorts: [], bobinas: {} });
  const script =
    "$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;" +
    "$d=@(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match '\\(COM\\d+\\)' -or $_.PNPDeviceID -like 'USBPRINT*' -or ($_.PNPDeviceID -like 'USB\\VID_*' -and ($_.PNPClass -eq 'Printer' -or $_.ConfigManagerErrorCode -eq 28)) } | " +
    'Select-Object Name,PNPDeviceID,PNPClass,ConfigManagerErrorCode);' +
    '$filas=@(Get-Printer | Select-Object -ExpandProperty PortName);' +
    "$u=@(Get-PrinterPort | Where-Object { $_.Name -like 'USB*' } | ForEach-Object { [pscustomobject]@{Port=$_.Name;Description=$_.Description;Used=($filas -contains $_.Name)} });" +
    // Tamanhos de papel que o driver de cada impressora aceita ("58mm x 3276mm", "80(72.1) x 297 mm"): dizem a bobina.
    '$p=@(Get-CimInstance Win32_Printer | ForEach-Object { [pscustomobject]@{Name=$_.Name;Papers=@($_.PrinterPaperNames)} });' +
    '[pscustomobject]@{Devices=$d;UsbPorts=$u;Papers=$p} | ConvertTo-Json -Compress -Depth 4';
  return new Promise((resolve) => {
    require('node:child_process').execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 20_000 },
      (_erro, saida) => {
        let lista = [];
        let portasUsb = [];
        let papeis = [];
        try {
          const lido = JSON.parse(String(saida || '').trim() || '{}');
          const lista1 = lido.Devices ?? [];
          lista = Array.isArray(lista1) ? lista1 : [lista1];
          const portas1 = lido.UsbPorts ?? [];
          portasUsb = Array.isArray(portas1) ? portas1 : [portas1];
          const papeis1 = lido.Papers ?? [];
          papeis = Array.isArray(papeis1) ? papeis1 : [papeis1];
        } catch {
          lista = [];
        }
        // Bobina de cada fila do Windows, pelo papel do driver (58 ou 80 mm; null quando não dá para saber).
        const bobinas = {};
        for (const item of papeis) if (item && item.Name) bobinas[String(item.Name)] = bobinaDoDriver(item.Papers);
        const ports = [];
        const usbWithoutPort = [];
        for (const item of lista) {
          const nome = String(item.Name || '');
          const id = String(item.PNPDeviceID || '');
          const com = (nome.match(/\((COM\d+)\)/i) || [])[1];
          if (com)
            ports.push({
              port: com.toUpperCase(),
              name: nome,
              usb: /^USB/i.test(id),
              brand: marcaUsb(id),
              // Aparelho com erro no Windows (ex.: código 10 depois de tirar o cabo com a porta em uso).
              broken: Boolean(item.ConfigManagerErrorCode)
            });
          else
            usbWithoutPort.push({
              name: nome || 'Aparelho USB',
              brand: marcaUsb(id),
              missingDriver: item.ConfigManagerErrorCode === 28
            });
        }
        ports.sort((a, b) => Number(a.port.slice(3)) - Number(b.port.slice(3)));
        const usbPrinterPorts = portasUsb
          .filter((item) => /^USB\d{3}$/i.test(String(item.Port || '')))
          .map((item) => ({
            port: String(item.Port).toUpperCase(),
            description: String(item.Description || ''),
            used: Boolean(item.Used)
          }));
        resolve({ ports, usbWithoutPort, usbPrinterPorts, bobinas });
      }
    );
  });
}

/**
 * Largura da bobina pelos tamanhos de papel do driver. Térmica de 58 mm lista "58mm", "57mm" ou "48mm" (a área
 * impressa); a de 80 mm, "80mm", "79mm", "76mm" ou "72mm". Driver que aceita as duas larguras não decide: null.
 */
function bobinaDoDriver(papeis) {
  const nomes = (Array.isArray(papeis) ? papeis : [papeis]).map((nome) => String(nome || '')).join(' | ');
  const tem58 = /(^|[^\d.])(58|57|48)(\s*\(|\s*mm|\s*x|\s*\*)/i.test(nomes);
  const tem80 = /(^|[^\d.])(80|79|76|72)(\s*\(|\s*mm|\s*x|\s*\*)/i.test(nomes);
  if (tem58 && !tem80) return 58;
  if (tem80 && !tem58) return 80;
  return null;
}

/** Janela invisível de desenho das comandas: criada uma vez e reaproveitada (desenhar fica bem mais rápido). */
let janelaComanda = null;
function janelaDeDesenho(largura) {
  if (!janelaComanda || janelaComanda.isDestroyed())
    janelaComanda = new BrowserWindow({
      show: false,
      width: largura,
      height: 1000,
      useContentSize: true,
      // Sem "adormecer" a janela parada: senão a próxima comanda espera para sempre.
      webPreferences: { sandbox: true, contextIsolation: true, offscreen: true, backgroundThrottling: false }
    });
  return janelaComanda;
}

/**
 * Desenha a comanda. Se a janela reaproveitada não responder em 8 s, descarta e tenta uma vez com uma nova.
 */
async function desenharComanda(html, largura) {
  for (let tentativa = 0; ; tentativa++) {
    let limite;
    try {
      return await Promise.race([
        desenharNaJanela(html, largura),
        new Promise((_, rejeitar) => {
          limite = setTimeout(() => rejeitar(Object.assign(new Error('desenho travou'), { code: 'EDESENHO' })), 8_000);
        })
      ]);
    } catch (error) {
      if (janelaComanda && !janelaComanda.isDestroyed()) janelaComanda.destroy();
      janelaComanda = null;
      if (tentativa >= 1) throw error;
    } finally {
      clearTimeout(limite);
    }
  }
}

/** Desenha a comanda (HTML) na janela invisível com a largura exata em pontos e devolve a imagem. */
async function desenharNaJanela(html, largura) {
  const janela = janelaDeDesenho(largura);
  try {
    // Começa baixa: a altura medida é a da comanda, não a da janela (comanda curta não ganha papel em branco).
    janela.setContentSize(largura, 100);
    await janela.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    janela.webContents.setZoomFactor(1);
    // Espera as imagens (logo) e mede a altura da comanda.
    const altura = await janela.webContents.executeJavaScript(
      `Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))
        .then(() => Math.ceil(document.body.getBoundingClientRect().height))`
    );
    const alturaFinal = Math.max(50, Math.min(16000, Number(altura) || 1000));
    // Novo tamanho: espera o próximo quadro desenhado (ou no máximo 150 ms).
    const quadro = new Promise((resolve) => {
      const pronto = () => resolve();
      janela.webContents.once('paint', pronto);
      setTimeout(() => {
        if (!janela.isDestroyed()) janela.webContents.removeListener('paint', pronto);
        resolve();
      }, 150);
    });
    janela.setContentSize(largura, alturaFinal);
    janela.webContents.invalidate();
    await quadro;
    // A primeira captura numa janela recém-criada pode falhar ("UnknownVizError") ou vir vazia antes do primeiro
    // quadro: tenta de novo algumas vezes.
    let imagem = null;
    for (let tentativa = 0; tentativa < 6 && !imagem; tentativa++) {
      try {
        const capturada = await janela.webContents.capturePage({ x: 0, y: 0, width: largura, height: alturaFinal });
        if (!capturada.isEmpty() && capturada.getSize().height > 0) imagem = capturada;
      } catch (erro) {
        if (tentativa === 5) throw erro;
      }
      if (!imagem) {
        janela.webContents.invalidate();
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
    if (!imagem) throw new Error('a comanda não ficou pronta para imprimir');
    if (imagem.getSize().width !== largura) imagem = imagem.resize({ width: largura, quality: 'best' });
    return imagem;
  } catch (error) {
    // Janela com problema: a próxima comanda cria outra.
    if (!janela.isDestroyed()) janela.destroy();
    if (janelaComanda === janela) janelaComanda = null;
    throw error;
  }
}

/**
 * Imagem -> comandos ESC/POS: preto e branco com pontilhado (a logo colorida vira tons de cinza),
 * impressa em faixas de 24 linhas (GS v 0), depois avanço, corte e gaveta. Faixas curtas cabem na memória pequena
 * das térmicas simples (58 mm genéricas): com faixas de 128 linhas elas perdiam bytes no meio da imagem e o resto
 * da comanda saía como letras ("ÿÿÿÿ").
 */
const FAIXA_GS_V = 24;
function comandoEscPos(imagem, { corte, gaveta, linhasExtras, modo = 'gs-v-0', limpeza = false }) {
  const { width: w, height: h } = imagem.getSize();
  const bgra = imagem.toBitmap();
  const cinza = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = bgra[i * 4 + 3] / 255;
    const lum = 0.114 * bgra[i * 4] + 0.587 * bgra[i * 4 + 1] + 0.299 * bgra[i * 4 + 2];
    cinza[i] = lum * a + 255 * (1 - a);
  }
  // Floyd–Steinberg: texto (preto puro) não muda; logo e foto ganham meio-tom.
  const preto = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const antigo = cinza[i];
      const novo = antigo < 128 ? 0 : 255;
      preto[i] = novo === 0 ? 1 : 0;
      const erro = antigo - novo;
      if (x + 1 < w) cinza[i + 1] += (erro * 7) / 16;
      if (y + 1 < h) {
        if (x > 0) cinza[i + w - 1] += (erro * 3) / 16;
        cinza[i + w] += (erro * 5) / 16;
        if (x + 1 < w) cinza[i + w + 1] += erro / 16;
      }
    }
  }
  const bytesPorLinha = Math.ceil(w / 8);
  const partes = [];
  // Limpeza (porta COM): se a comanda anterior foi cortada no meio da imagem (cabo mexido, porta fechada cedo), a
  // impressora ainda espera o resto dela e engoliria o começo desta, inclusive o ESC @. Bytes nulos completam a
  // imagem pendente com branco (no máximo um bloco de 128 linhas) e a impressora volta ao normal sozinha; sem nada
  // pendente, ela ignora os bytes nulos.
  if (limpeza) partes.push(Buffer.alloc(Math.max(bytesPorLinha, 72) * 128, 0));
  partes.push(Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x00]));
  if (modo === 'esc-star') {
    // Modo de compatibilidade (ESC * 33): faixas de 24 pontos, coluna por coluna. É o comando de imagem mais
    // antigo do padrão: as térmicas simples que imprimem símbolos com o GS v 0 entendem este.
    partes.push(Buffer.from([0x1b, 0x33, 24]));
    for (let topo = 0; topo < h; topo += 24) {
      const faixa = Buffer.alloc(5 + w * 3 + 1);
      faixa.set([0x1b, 0x2a, 33, w & 0xff, w >> 8]);
      for (let x = 0; x < w; x++)
        for (let k = 0; k < 24; k++) {
          const y = topo + k;
          if (y < h && preto[y * w + x]) faixa[5 + x * 3 + (k >> 3)] |= 0x80 >> (k & 7);
        }
      faixa[5 + w * 3] = 0x0a;
      partes.push(faixa);
    }
    partes.push(Buffer.from([0x1b, 0x32]));
  } else {
    for (let topo = 0; topo < h; topo += FAIXA_GS_V) {
      const alt = Math.min(FAIXA_GS_V, h - topo);
      const bloco = Buffer.alloc(8 + bytesPorLinha * alt);
      bloco.set([0x1d, 0x76, 0x30, 0x00, bytesPorLinha & 0xff, bytesPorLinha >> 8, alt & 0xff, alt >> 8]);
      for (let y = 0; y < alt; y++)
        for (let x = 0; x < w; x++)
          if (preto[(topo + y) * w + x]) bloco[8 + y * bytesPorLinha + (x >> 3)] |= 0x80 >> (x & 7);
      partes.push(bloco);
    }
  }
  // Avanço até a lâmina passar do fim da comanda, mais as linhas extras escolhidas.
  partes.push(Buffer.alloc(5 + linhasExtras, 0x0a));
  if (corte === 'esc-i') partes.push(Buffer.from([0x1b, 0x69]));
  else if (corte === 'gs-v-0') partes.push(Buffer.from([0x1d, 0x56, 0x00]));
  else if (corte === 'gs-v-1') partes.push(Buffer.from([0x1d, 0x56, 0x01]));
  // Corte com avanço próprio (GS V 66 n) e o corte parcial antigo da Epson (ESC m).
  else if (corte === 'gs-v-66') partes.push(Buffer.from([0x1d, 0x56, 0x42, 0x00]));
  else if (corte === 'esc-m') partes.push(Buffer.from([0x1b, 0x6d]));
  if (gaveta !== 'disabled') partes.push(Buffer.from([0x1b, 0x70, gaveta === 'pin5' ? 1 : 0, 0x19, 0xfa]));
  return Buffer.concat(partes);
}

/** Pontos pretos em cada valor de byte. */
const PONTOS = Uint8Array.from({ length: 256 }, (_, v) => v.toString(2).replace(/0/g, '').length);
/** Tamanho de cada pedaço enviado à porta; o envio fica no máximo 3 pedaços (1,5 KB) à frente do papel. */
const PEDACO_PORTA = 512;
const PEDACOS_ADIANTADOS = 3;

/**
 * Quando a térmica termina de imprimir cada pedaço de 512 bytes da comanda (ms desde o início), supondo uma
 * impressora lenta: 40 mm/s (320 linhas por segundo) e mais devagar nas linhas muito pretas (faixas de título,
 * logo), porque a cabeça não aquece tantos pontos de uma vez. As térmicas simples não avisam que a memória
 * encheu: o que chega a mais se perde e o resto da imagem sai como símbolos ("ÿÿÿÿ"). Mandar no ritmo da mais
 * lenta custa só alguns segundos nas rápidas.
 */
function prazosDoEnvio(dados, linhasPorSegundo = 320) {
  const msLinha = 1000 / linhasPorSegundo;
  const custo = (pretos, total) => msLinha * (1 + Math.max(0, pretos / total - 0.25) * 2);
  const prazos = [];
  let t = 0;
  let i = 0;
  const marca = () => {
    while ((prazos.length + 1) * PEDACO_PORTA <= i) prazos.push(Math.round(t));
  };
  while (i < dados.length) {
    if (dados[i] === 0x1d && dados[i + 1] === 0x76 && dados[i + 2] === 0x30 && i + 8 <= dados.length) {
      const porLinha = dados[i + 4] + dados[i + 5] * 256;
      const alt = dados[i + 6] + dados[i + 7] * 256;
      i += 8;
      for (let y = 0; y < alt && i < dados.length; y++) {
        let pretos = 0;
        for (let x = 0; x < porLinha && i < dados.length; x++, i++) pretos += PONTOS[dados[i]];
        t += custo(pretos, Math.max(1, porLinha * 8));
        marca();
      }
      continue;
    }
    if (dados[i] === 0x1b && dados[i + 1] === 0x2a && i + 5 <= dados.length) {
      const w = dados[i + 3] + dados[i + 4] * 256;
      const fim = Math.min(dados.length, i + 5 + w * 3);
      let pretos = 0;
      for (i += 5; i < fim; i++) pretos += PONTOS[dados[i]];
      t += 24 * custo(pretos, Math.max(1, w * 24));
      marca();
      continue;
    }
    if (dados[i] === 0x0a)
      t += msLinha * 12; // avanço de uma linha de texto
    else if (dados[i] === 0x1b && (dados[i + 1] === 0x69 || dados[i + 1] === 0x6d))
      t += 400; // corte
    else if (dados[i] === 0x1d && dados[i + 1] === 0x56) t += 400;
    i++;
    marca();
  }
  while (prazos.length < Math.ceil(dados.length / PEDACO_PORTA)) prazos.push(Math.round(t));
  return prazos;
}

/**
 * Envio para a porta COM: um PowerShell fica aberto em segundo plano e recebe as comandas (porta e arquivo, uma
 * por linha). Usa o SerialPort do Windows com o sinal DTR ligado: sem ele, térmicas USB como a Bematech ficam
 * esperando. Abrir o PowerShell a cada comanda custava um tempo que a loja percebia.
 */
const SCRIPT_PORTA = `$ErrorActionPreference = 'Stop'
while ($true) {
  $linha = [Console]::In.ReadLine()
  if ($linha -eq $null) { break }
  $partes = $linha.Split('|')
  $resposta = 'OK'
  try {
    $dados = [IO.File]::ReadAllBytes($partes[1])
    # Ritmo: a porta USB entrega muito mais rápido do que a térmica imprime; as simples não seguram o excesso e
    # perdem bytes no meio da imagem. $prazos diz quando o papel termina cada pedaço de 512 bytes: o pedaço novo só
    # sai quando o de 3 pedaços atrás já foi impresso.
    $prazos = @(); if ($partes.Length -gt 2 -and $partes[2]) { $prazos = @($partes[2].Split(',') | ForEach-Object { [double]$_ }) }
    $p = New-Object IO.Ports.SerialPort $partes[0], 115200, 'None', 8, 'One'
    $p.DtrEnable = $true; $p.RtsEnable = $true; $p.WriteTimeout = 60000
    try { $p.Open() } catch { $resposta = 'ERR:ABRIR:' + $_.Exception.GetType().Name }
    if ($resposta -eq 'OK') {
      try {
        $relogio = [Diagnostics.Stopwatch]::StartNew()
        # $fins: quando o papel termina cada pedaço já enviado. Um pedaço só começa a ser impresso depois de chegar
        # e depois do anterior; o tempo de cada um vem de $prazos.
        $fins = New-Object 'System.Collections.Generic.List[double]'
        $k = 0; $fim = 0.0
        for ($i = 0; $i -lt $dados.Length; $i += 512) {
          if ($k -ge 3) {
            $espera = $fins[$k - 3] - $relogio.ElapsedMilliseconds
            if ($espera -gt 5) { Start-Sleep -Milliseconds ([int]$espera) }
          }
          $p.Write($dados, $i, [Math]::Min(512, $dados.Length - $i))
          $limitePedaco = [DateTime]::Now.AddSeconds(5)
          while ($p.BytesToWrite -gt 0 -and [DateTime]::Now -lt $limitePedaco) { Start-Sleep -Milliseconds 2 }
          $duracao = 0.0
          if ($prazos.Length -gt $k) { $duracao = $prazos[$k]; if ($k -gt 0) { $duracao -= $prazos[$k - 1] } }
          $fim = [Math]::Max($fim, [double]$relogio.ElapsedMilliseconds) + $duracao
          $fins.Add($fim)
          $k++
        }
        $p.BaseStream.Flush()
        # Fechar a porta descarta o que ainda não saiu: espera a fila de envio esvaziar (a impressora recebe mais
        # devagar do que o sistema manda). Antes fechava em 60 ms e o fim da comanda se perdia: a impressora ficava
        # esperando o resto da imagem e a comanda seguinte saía com letras estranhas até desligar a impressora.
        $limite = [DateTime]::Now.AddSeconds(60)
        while ($p.BytesToWrite -gt 0 -and [DateTime]::Now -lt $limite) { Start-Sleep -Milliseconds 25 }
        Start-Sleep -Milliseconds 300
      } catch { $resposta = 'ERR:ESCREVER:' + $_.Exception.GetType().Name } finally { $p.Close() }
    }
  } catch { $resposta = 'ERR:OUTRO:' + $_.Exception.GetType().Name }
  [Console]::Out.WriteLine($resposta)
  [Console]::Out.Flush()
}
`;
let trabalhadorPorta = null;

function iniciarTrabalhadorPorta() {
  if (trabalhadorPorta && !trabalhadorPorta.processo.killed && trabalhadorPorta.processo.exitCode === null)
    return trabalhadorPorta;
  const os = require('node:os');
  const arquivo = path.join(os.tmpdir(), `deliverydq-porta-${process.pid}.ps1`);
  fs.writeFileSync(arquivo, `\ufeff${SCRIPT_PORTA}`, 'utf8');
  const processo = require('node:child_process').spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', arquivo],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  );
  const trabalhador = { processo, esperando: [], resto: '' };
  processo.stdout.setEncoding('utf8');
  processo.stdout.on('data', (pedaco) => {
    trabalhador.resto += pedaco;
    let fim;
    while ((fim = trabalhador.resto.indexOf('\n')) >= 0) {
      const linha = trabalhador.resto.slice(0, fim).trim();
      trabalhador.resto = trabalhador.resto.slice(fim + 1);
      if (linha) trabalhador.esperando.shift()?.(linha);
    }
  });
  processo.on('exit', () => {
    for (const responder of trabalhador.esperando.splice(0)) responder('ERR:OUTRO:encerrado');
    if (trabalhadorPorta === trabalhador) trabalhadorPorta = null;
  });
  app.once('will-quit', () => processo.kill());
  trabalhadorPorta = trabalhador;
  return trabalhador;
}

async function escreverNaPorta(porta, dados, prazos = []) {
  const os = require('node:os');
  const temporario = path.join(os.tmpdir(), `deliverydq-comanda-${process.pid}-${Date.now()}.bin`);
  await fs.promises.writeFile(temporario, dados);
  try {
    const trabalhador = iniciarTrabalhadorPorta();
    let limite;
    const resposta = await Promise.race([
      new Promise((resolve) => {
        trabalhador.esperando.push(resolve);
        trabalhador.processo.stdin.write(`${porta}|${temporario}|${prazos.join(',')}\n`);
      }),
      new Promise((resolve) => {
        limite = setTimeout(() => resolve('ERR:TEMPO'), 90_000);
      })
    ]);
    clearTimeout(limite);
    if (resposta === 'OK') return;
    // Qualquer erro (impressora desligada, cabo tirado, travou no meio): o envio recomeça do zero na próxima
    // comanda, sem nada preso na porta (porta presa faz o Windows travar a impressora quando o cabo volta).
    trabalhador.processo.kill();
    if (resposta === 'ERR:TEMPO') throw Object.assign(new Error('tempo'), { code: 'ETIMEDOUT' });
    const codigo = /UnauthorizedAccess/i.test(resposta)
      ? 'EBUSY'
      : /ABRIR:/i.test(resposta)
        ? 'ENOENT'
        : /Timeout/i.test(resposta)
          ? 'ETIMEDOUT'
          : '';
    throw Object.assign(new Error(resposta), { code: codigo });
  } finally {
    fs.promises.unlink(temporario).catch(() => undefined);
  }
}

/**
 * Envio pela porta COM que aguenta a impressora sendo desligada, ficando sem energia ou com o cabo tirado e posto
 * de novo: se falhar, procura a impressora outra vez. Voltou na mesma porta ou em outra, tenta de novo; se o
 * Windows travou o aparelho, avisa como resolver. Devolve a porta usada.
 */
async function escreverNaPortaComRecuperacao(porta, dados, prazos) {
  try {
    await escreverNaPorta(porta, dados, prazos);
    return porta;
  } catch (erro) {
    if (!['ENOENT', 'EBUSY', 'ETIMEDOUT', ''].includes(erro?.code ?? '')) throw erro;
    const { ports } = await dispositivosDeImpressao().catch(() => ({ ports: [] }));
    const usb = ports.filter((item) => item.usb);
    const mesma = usb.find((item) => item.port === porta);
    if (mesma?.broken || (!mesma && usb.length && usb.every((item) => item.broken)))
      throw Object.assign(new Error('aparelho com erro'), { code: 'EDEVERRO' });
    // Mesma porta de volta (o envio foi recomeçado) ou a impressora em outra porta USB.
    const destino = mesma
      ? porta
      : (usb.find((item) => !item.broken && item.brand) ?? usb.find((item) => !item.broken))?.port;
    if (!destino) throw erro;
    await escreverNaPorta(destino, dados, prazos);
    return destino;
  }
}

function mensagemDaPorta(erro, porta) {
  const codigo = erro && erro.code;
  if (codigo === 'EDEVERRO')
    return 'A impressora travou no Windows (isso acontece quando ela desliga ou o cabo sai). Tire o cabo USB e coloque de novo, ou desligue e ligue a impressora. As comandas saem sozinhas quando ela voltar.';
  if (String(porta).startsWith('impressora ') && (codigo === 'ENOENT' || codigo === 'ETIMEDOUT'))
    return `Não foi possível falar com a ${porta}. Confira se ela está ligada e na mesma rede (Wi-Fi ou cabo) deste computador.`;
  if (codigo === 'ENOENT')
    return `A impressora não está na ${porta}. Confira se ela está ligada e com o cabo conectado.`;
  if (codigo === 'EBUSY' || codigo === 'EPERM' || codigo === 'EACCES')
    return `A ${porta} está sendo usada por outro programa. Feche-o e tente de novo.`;
  if (codigo === 'ETIMEDOUT') return 'A impressora não respondeu. Confira o papel e se ela está ligada.';
  return erro instanceof Error ? `Não foi possível imprimir (${erro.message}).` : 'Não foi possível imprimir.';
}

/** Roda um script PowerShell gravado num arquivo temporário (apagado depois), com parâmetros. */
async function rodarPowerShell(conteudo, parametros, tempoLimite = 90_000) {
  const os = require('node:os');
  const arquivo = path.join(
    os.tmpdir(),
    `deliverydq-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`
  );
  // BOM: o PowerShell 5 lê o arquivo como UTF-8.
  await fs.promises.writeFile(arquivo, `\ufeff${conteudo}`, 'utf8');
  try {
    return await new Promise((resolve) => {
      require('node:child_process').execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', arquivo, ...parametros],
        { windowsHide: true, timeout: tempoLimite },
        (erro, saida) =>
          resolve({
            codigo: erro ? (typeof erro.code === 'number' ? erro.code : -1) : 0,
            saida: String(saida || '').trim(),
            morto: Boolean(erro && erro.killed)
          })
      );
    });
  } finally {
    fs.promises.unlink(arquivo).catch(() => undefined);
  }
}

/** Envia os bytes (ESC/POS) para uma fila do Windows em modo RAW: o driver não mexe na comanda. */
const SCRIPT_RAW = `param([string]$Fila, [string]$Arquivo)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class DeliveryDasQuebradasRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string nome, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int nivel, DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] b, int n, out int escritos);
  public static string Enviar(string nome, byte[] dados) {
    IntPtr h;
    if (!OpenPrinter(nome, out h, IntPtr.Zero)) return "ABRIR";
    try {
      DOCINFO di = new DOCINFO(); di.pDocName = "Comanda Delivery das Quebradas"; di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) return "DOC";
      StartPagePrinter(h);
      int escritos;
      bool ok = WritePrinter(h, dados, dados.Length, out escritos);
      EndPagePrinter(h);
      EndDocPrinter(h);
      return ok && escritos == dados.Length ? "OK" : "ESCREVER";
    } finally { ClosePrinter(h); }
  }
}
"@
Write-Output ([DeliveryDasQuebradasRaw]::Enviar($Fila, [IO.File]::ReadAllBytes($Arquivo)))
`;

async function escreverNaFilaDoWindows(fila, dados) {
  const os = require('node:os');
  const temporario = path.join(os.tmpdir(), `deliverydq-comanda-${process.pid}-${Date.now()}.bin`);
  await fs.promises.writeFile(temporario, dados);
  try {
    const { saida, morto } = await rodarPowerShell(SCRIPT_RAW, ['-Fila', fila, '-Arquivo', temporario]);
    if (/(^|\n)OK\s*$/.test(saida)) return;
    if (morto) throw Object.assign(new Error('tempo'), { code: 'ETIMEDOUT' });
    if (/ABRIR/.test(saida)) throw Object.assign(new Error('fila'), { code: 'ENOENT' });
    throw new Error(saida.split('\n').pop() || 'a impressora recusou');
  } finally {
    fs.promises.unlink(temporario).catch(() => undefined);
  }
}

/** Nome da fila criada pelo "Instalar impressora". */
const FILA_DELIVERYDQ = 'Termica Delivery das Quebradas';

/**
 * Cria a fila "Termica Delivery das Quebradas" na porta USB, com o driver "Generic / Text Only" que já vem no Windows.
 * Roda com elevação (o Windows mostra a confirmação de administrador). A comanda vai em RAW, então o driver
 * genérico basta para qualquer térmica ESC/POS.
 */
async function instalarImpressoraGenerica(porta) {
  if (process.platform !== 'win32') return { ok: false, message: 'Disponível só no Windows.' };
  const instalar = `param([string]$Porta, [string]$Nome)
$ErrorActionPreference = 'Stop'
try {
  if (-not (Get-PrinterDriver -Name 'Generic / Text Only' -ErrorAction SilentlyContinue)) { Add-PrinterDriver -Name 'Generic / Text Only' }
  $existente = Get-Printer -Name $Nome -ErrorAction SilentlyContinue
  if ($existente) { Set-Printer -Name $Nome -PortName $Porta } else { Add-Printer -Name $Nome -DriverName 'Generic / Text Only' -PortName $Porta }
  exit 0
} catch { exit 3 }
`;
  const os = require('node:os');
  const arquivo = path.join(os.tmpdir(), `deliverydq-instalar-${Date.now()}.ps1`);
  await fs.promises.writeFile(arquivo, `\ufeff${instalar}`, 'utf8');
  // Start-Process -Verb RunAs: a confirmação do Windows. Cancelada, o Start-Process falha (código 5).
  const elevar = `param([string]$Arquivo, [string]$Porta, [string]$Nome)
try {
  $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',('"' + $Arquivo + '"'),'-Porta',$Porta,'-Nome',('"' + $Nome + '"'))
  exit $p.ExitCode
} catch { exit 5 }
`;
  try {
    const { codigo } = await rodarPowerShell(
      elevar,
      ['-Arquivo', arquivo, '-Porta', porta, '-Nome', FILA_DELIVERYDQ],
      180_000
    );
    if (codigo === 0) return { ok: true, printer: FILA_DELIVERYDQ };
    if (codigo === 5) return { ok: false, message: 'A instalação foi cancelada na confirmação do Windows.' };
    return {
      ok: false,
      message: 'O Windows não conseguiu instalar a impressora. Tente de novo ou instale o driver do fabricante.'
    };
  } finally {
    fs.promises.unlink(arquivo).catch(() => undefined);
  }
}

/* ---------- impressora de rede (cabo ou Wi-Fi, porta 9100) ---------- */

/** Só endereços da rede local (192.168.x.x, 10.x.x.x, 172.16-31.x.x); porta 9100 por padrão. */
function enderecoDeRede(texto) {
  const achado = String(texto || '')
    .trim()
    .match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{2,5}))?$/);
  if (!achado) return null;
  const partes = achado[1].split('.').map(Number);
  if (partes.some((parte) => parte > 255)) return null;
  const local =
    partes[0] === 10 ||
    (partes[0] === 192 && partes[1] === 168) ||
    (partes[0] === 172 && partes[1] >= 16 && partes[1] <= 31);
  const port = achado[2] ? Number(achado[2]) : 9100;
  if (!local || port < 1 || port > 65535) return null;
  return { host: achado[1], port };
}

/**
 * Procura impressoras na rede local: testa a porta 9100 (a das térmicas de rede) em todos os endereços da rede
 * deste computador (/24), com pouco tempo de espera. Devolve os que responderam.
 */
async function impressorasNaRede() {
  const net = require('node:net');
  const os = require('node:os');
  const redes = new Set();
  for (const lista of Object.values(os.networkInterfaces()))
    for (const item of lista || [])
      if (item.family === 'IPv4' && !item.internal && enderecoDeRede(item.address))
        redes.add(item.address.split('.').slice(0, 3).join('.'));
  const testar = (host) =>
    new Promise((resolve) => {
      const socket = net.connect({ host, port: 9100 });
      const fim = (ok) => {
        socket.destroy();
        resolve(ok ? { host, port: 9100 } : null);
      };
      socket.setTimeout(700, () => fim(false));
      socket.once('connect', () => fim(true));
      socket.once('error', () => fim(false));
    });
  const achados = [];
  for (const rede of [...redes].slice(0, 3)) {
    const resultados = await Promise.all(Array.from({ length: 254 }, (_, i) => testar(`${rede}.${i + 1}`)));
    achados.push(...resultados.filter(Boolean));
  }
  return achados;
}

/** Envia a comanda para a impressora de rede (TCP, porta 9100), com tempo limite. */
function escreverNaRede({ host, port }, dados) {
  const net = require('node:net');
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let terminou = false;
    const falhar = (erro) => {
      if (terminou) return;
      terminou = true;
      socket.destroy();
      reject(erro);
    };
    socket.setTimeout(15_000, () => falhar(Object.assign(new Error('tempo'), { code: 'ETIMEDOUT' })));
    socket.once('error', (erro) =>
      falhar(
        Object.assign(erro, {
          code: erro.code === 'ECONNREFUSED' || erro.code === 'EHOSTUNREACH' ? 'ENOENT' : erro.code
        })
      )
    );
    socket.once('connect', () => {
      socket.end(dados, () => {
        if (terminou) return;
        terminou = true;
        resolve();
      });
    });
  });
}
