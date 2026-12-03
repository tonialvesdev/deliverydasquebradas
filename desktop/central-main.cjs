/**
 * Launcher da Central DDQ (equipe da plataforma). Pacote separado do app da loja (desktop/main.cjs): outro nome,
 * outro atalho, outra pasta de dados e outro canal de atualização (/downloads/central). Só abre a Central do
 * servidor na nuvem (/central); não tem servidor local, impressão nem modo sem internet.
 */
const { app, BrowserWindow, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const APP_ID = 'com.deliverydq.central';
const NOME = 'Central DDQ';

function lerConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'central.json'), 'utf8'));
  } catch {
    return {};
  }
}
const config = lerConfig();
const origem = (() => {
  try {
    return new URL(process.env.DELIVERYDQ_CLOUD_URL || config.cloudUrl).origin;
  } catch {
    return '';
  }
})();
const enderecoDaCentral = () => new URL('/central', origem).toString();

let janela = null;

/** Mesma origem fica na janela (Central, login do gestor para entrar); o resto abre no navegador. */
function daCentral(url) {
  try {
    return new URL(url).origin === origem;
  } catch {
    return false;
  }
}

const PAGINA_SEM_INTERNET = (tentar) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><title>${NOME}</title>
<body style="margin:0;display:grid;place-items:center;height:100vh;background:#17130e;color:#fff;font:16px system-ui,sans-serif;text-align:center">
<div><h1 style="font-size:22px">Sem conexão com a Central</h1>
<p style="color:#d9cfc2">Confira a internet. A Central funciona só on-line.</p>
<a href="${tentar}" style="display:inline-block;margin-top:12px;padding:12px 20px;border-radius:12px;background:#fcbe14;color:#17130e;font-weight:700;text-decoration:none">Tentar de novo</a></div>
</body></html>`)}`;

function criarJanela() {
  janela = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    title: NOME,
    backgroundColor: '#17130e',
    icon: path.join(__dirname, '..', 'launcher', 'central.ico'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true }
  });
  janela.on('page-title-updated', (evento) => {
    evento.preventDefault();
    janela.setTitle(NOME);
  });
  const { webContents } = janela;
  webContents.setWindowOpenHandler(({ url }) => {
    if (daCentral(url)) return { action: 'allow' };
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (evento, url) => {
    if (url.startsWith('data:') || daCentral(url)) return;
    evento.preventDefault();
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
  });
  webContents.on('did-fail-load', (_evento, codigo, _descricao, url, principal) => {
    if (principal && codigo !== -3 && !url.startsWith('data:'))
      void janela.loadURL(PAGINA_SEM_INTERNET(enderecoDaCentral()));
  });
  if (!origem) {
    void janela.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent('<p style="font:16px system-ui;padding:24px">Este instalador não tem o endereço do servidor. Baixe de novo pela página da equipe.</p>')}`
    );
    return;
  }
  void janela.loadURL(enderecoDaCentral());
}

/** Atualização: canal próprio da Central. Baixa sozinho e instala ao fechar, ou na hora se a pessoa quiser. */
function atualizacoes() {
  const canal = String(config.updateUrl || (origem ? `${origem}/downloads/central` : '')).replace(/\/$/, '');
  if (!app.isPackaged || !canal || process.env.PORTABLE_EXECUTABLE_DIR) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }
  // Um pedaço por pedido: baixa só os blocos que mudaram desde a versão instalada.
  autoUpdater.setFeedURL({ provider: 'generic', url: canal, useMultipleRangeRequest: false });
  // Igual ao app da loja: avisa a versão nova e só baixa se a pessoa aceitar. "Depois" não instala nada ao fechar.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.disableWebInstaller = true;
  let oferecida = '';
  let baixando = false;
  const progresso = (valor) => {
    if (janela && !janela.isDestroyed()) janela.setProgressBar(valor);
  };
  autoUpdater.on('error', (erro) => {
    console.warn('[central] atualização:', erro?.message || erro);
    if (!baixando) return;
    baixando = false;
    progresso(-1);
    if (janela && !janela.isDestroyed())
      void dialog.showMessageBox(janela, {
        type: 'warning',
        title: 'Atualização',
        message: 'Não foi possível baixar a atualização.',
        detail: 'Confira a internet. A Central avisa de novo na próxima vez que abrir.',
        buttons: ['OK']
      });
  });
  autoUpdater.on('update-available', async (info) => {
    if (baixando || oferecida === info.version || !janela || janela.isDestroyed()) return;
    oferecida = info.version;
    const { response } = await dialog.showMessageBox(janela, {
      type: 'info',
      title: 'Atualização disponível',
      message: `Nova versão da Central DDQ: ${info.version}`,
      detail: `Você está na versão ${app.getVersion()}. Ao atualizar, a Central baixa a versão nova e reinicia sozinha em cerca de um minuto. Nada do que está no servidor muda.`,
      buttons: ['Atualizar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1
    });
    if (response !== 0) return;
    baixando = true;
    progresso(2);
    autoUpdater.downloadUpdate().catch(() => undefined);
  });
  autoUpdater.on('download-progress', (estado) => progresso(Math.max(0.01, (estado.percent || 0) / 100)));
  autoUpdater.on('update-downloaded', () => {
    progresso(-1);
    autoUpdater.quitAndInstall(true, true);
  });
  const conferir = () => {
    if (!baixando) autoUpdater.checkForUpdates().catch(() => undefined);
  };
  conferir();
  // Aberta o dia todo: confere a cada 6 horas (a pergunta de uma versão já recusada só volta ao reabrir).
  setInterval(conferir, 6 * 60 * 60 * 1000);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!janela) return;
    if (janela.isMinimized()) janela.restore();
    janela.focus();
  });
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
    Menu.setApplicationMenu(null);
    criarJanela();
    atualizacoes();
  });
  app.on('window-all-closed', () => app.quit());
}
