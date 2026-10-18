const { app, BrowserWindow, dialog, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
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

async function createWindow() {
  const localOrigin = await startLocalApplication();
  mainWindow = new BrowserWindow({
    title: 'MaisPedido AI',
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#f4f7ff',
    autoHideMenuBar: true,
    icon: path.join(app.getAppPath(), 'launcher', 'maispedido.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url) || url.startsWith(localOrigin)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(localOrigin)) event.preventDefault();
  });
  const lockApplicationZoom = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.setZoomFactor(1);
    void mainWindow.webContents.setVisualZoomLevelLimits(1, 1);
  };
  mainWindow.webContents.on('did-finish-load', lockApplicationZoom);
  mainWindow.webContents.on('zoom-changed', (event) => {
    event.preventDefault();
    lockApplicationZoom();
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const zoomShortcut = (input.control || input.meta) && ['+', '-', '=', '0', 'Add', 'Subtract'].includes(input.key);
    if (zoomShortcut) event.preventDefault();
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  await mainWindow.loadURL(localOrigin);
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
