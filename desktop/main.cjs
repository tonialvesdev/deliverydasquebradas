const { app, BaseWindow, BrowserWindow, WebContentsView, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Pasta de dados alternativa (testes e desenvolvimento), para não misturar com o app instalado.
if (process.env.MAISPEDIDO_USER_DATA_DIR) app.setPath('userData', process.env.MAISPEDIDO_USER_DATA_DIR);

/** Altura da barra de título no estilo macOS (desktop/titlebar.html). */
const TITLEBAR_HEIGHT = 38;

let mainWindow = null;
let titleView = null;
let appView = null;
let localServer = null;

function configurePrivateStorage() {
  const privateRoot = path.join(app.getPath('userData'), 'private');
  const dataDirectory = path.join(privateRoot, 'data');
  fs.mkdirSync(dataDirectory, { recursive: true });
  process.env.NODE_ENV = 'production';
  delete process.env.DESATIVAR_DEMO;
  process.env.MAISPEDIDO_DATA_DIR = dataDirectory;
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = path.join(privateRoot, 'session-secret');
  process.env.MAISPEDIDO_WEB_DIR = path.join(app.getAppPath(), 'dist');
  process.env.MAISPEDIDO_DEMO_SEED_FILE = path.join(app.getAppPath(), 'desktop', 'demo-account.json');
  process.env.MAISPEDIDO_LAN_TEST_ENABLED = 'true';
  delete process.env.MOSTRAR_CREDENCIAIS_DEMO;
  delete process.env.DEMO_EMAIL;
}

async function startLocalApplication() {
  configurePrivateStorage();
  const { createApp, initializeApplication } = require('./server.cjs');
  await initializeApplication();
  const expressApp = createApp();
  await new Promise((resolve, reject) => {
    localServer = expressApp.listen(0, '0.0.0.0', resolve);
    localServer.once('error', reject);
  });
  const address = localServer.address();
  if (!address || typeof address === 'string') throw new Error('Não foi possível iniciar o serviço local.');
  return `http://127.0.0.1:${address.port}`;
}

/**
 * A janela não tem moldura do Windows: em cima fica a barra no estilo macOS
 * (titlebar.html) e, logo abaixo, o sistema. São duas áreas separadas, então o
 * sistema continua com a altura e a rolagem de sempre.
 */
async function createWindow() {
  const localOrigin = await startLocalApplication();
  const isMac = process.platform === 'darwin';
  mainWindow = new BaseWindow({
    title: 'MaisPedido AI',
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#f4f7ff',
    icon: path.join(app.getAppPath(), 'launcher', 'maispedido.ico'),
    // No Mac, os botões são os do próprio sistema, posicionados dentro da nossa barra.
    ...(isMac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 13 } } : {})
  });

  const secure = { contextIsolation: true, nodeIntegration: false, sandbox: true };
  titleView = new WebContentsView({ webPreferences: { ...secure, preload: path.join(__dirname, 'titlebar-preload.cjs'), devTools: !app.isPackaged } });
  appView = new WebContentsView({ webPreferences: { ...secure, preload: path.join(__dirname, 'app-preload.cjs'), devTools: !app.isPackaged } });
  mainWindow.contentView.addChildView(titleView);
  mainWindow.contentView.addChildView(appView);

  const layout = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const { width, height } = mainWindow.getContentBounds();
    titleView.setBounds({ x: 0, y: 0, width, height: TITLEBAR_HEIGHT });
    appView.setBounds({ x: 0, y: TITLEBAR_HEIGHT, width, height: Math.max(0, height - TITLEBAR_HEIGHT) });
  };
  layout();
  mainWindow.on('resize', layout);

  // Estado da janela para a barra: botão verde (maximizar/restaurar) e aparência sem foco.
  const sendState = () => {
    if (!mainWindow || mainWindow.isDestroyed() || titleView.webContents.isDestroyed()) return;
    titleView.webContents.send('janela:estado', { maximizada: mainWindow.isMaximized(), focada: mainWindow.isFocused() });
  };
  ['maximize', 'unmaximize', 'focus', 'blur', 'restore'].forEach((event) => mainWindow.on(event, sendState));
  titleView.webContents.on('did-finish-load', sendState);

  // Comandos aceitos só da barra de título; o tema, só do sistema.
  const fromTitle = (event) => Boolean(titleView) && event.sender.id === titleView.webContents.id;
  ipcMain.on('janela:minimizar', (event) => { if (fromTitle(event)) mainWindow.minimize(); });
  ipcMain.on('janela:alternar-maximizar', (event) => {
    if (!fromTitle(event)) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
  });
  ipcMain.on('janela:fechar', (event) => { if (fromTitle(event)) mainWindow.close(); });
  ipcMain.on('janela:tema', (event, tema) => {
    if (!appView || !titleView || event.sender.id !== appView.webContents.id || titleView.webContents.isDestroyed()) return;
    titleView.webContents.send('janela:tema', tema === 'dark' ? 'dark' : 'light');
  });
  const fromApp = (event) => Boolean(appView) && event.sender.id === appView.webContents.id;

  // Impressoras instaladas no computador, para escolher onde sai a comanda.
  ipcMain.handle('impressao:listar', async (event) => {
    if (!fromApp(event)) return [];
    const printers = await appView.webContents.getPrintersAsync();
    return printers.map((printer) => ({ name: printer.name, displayName: printer.displayName || printer.name }));
  });

  // Impressão direta (sem a janela de impressão): a comanda vai numa janela invisível, sem scripts.
  ipcMain.handle('impressao:imprimir', async (event, pedido) => {
    if (!fromApp(event) || !pedido || typeof pedido.html !== 'string' || pedido.html.length > 2_000_000) return { ok: false, message: 'Pedido de impressão inválido.' };
    const deviceName = typeof pedido.deviceName === 'string' && pedido.deviceName ? pedido.deviceName : undefined;
    const janela = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try {
      await janela.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pedido.html)}`);
      return await new Promise((resolve) => {
        janela.webContents.print({ silent: true, printBackground: true, deviceName, margins: { marginType: 'none' } }, (ok, motivo) => {
          resolve(ok ? { ok: true } : { ok: false, message: motivo ? `A impressora não imprimiu (${motivo}).` : 'A impressora não respondeu.' });
        });
      });
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Não foi possível imprimir.' };
    } finally {
      setTimeout(() => { if (!janela.isDestroyed()) janela.destroy(); }, 1500);
    }
  });

  // Pasta extra das cópias de segurança: seletor nativo do Windows/Mac. Devolve '' se cancelar.
  ipcMain.handle('sistema:escolher-pasta', async (event) => {
    if (!fromApp(event)) return '';
    const escolha = await dialog.showOpenDialog(mainWindow, { title: 'Pasta para as cópias de segurança', properties: ['openDirectory', 'createDirectory'] });
    return escolha.canceled ? '' : escolha.filePaths[0] || '';
  });

  const contents = appView.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url) || url.startsWith(localOrigin)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith(localOrigin)) event.preventDefault();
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
  });

  await titleView.webContents.loadFile(path.join(__dirname, 'titlebar.html'));
  contents.once('did-finish-load', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show(); });
  await contents.loadURL(localOrigin);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(createWindow).catch((error) => {
    dialog.showErrorBox('MaisPedido AI', `Não foi possível iniciar o sistema.\n\n${error instanceof Error ? error.message : String(error)}`);
    app.quit();
  });
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  if (localServer) localServer.close();
});
