// Ponte mínima entre o sistema (React) e o app desktop: hoje, só o tema claro/noite para a barra de título.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maispedidoDesktop', {
  avisarTema: (tema) => ipcRenderer.send('janela:tema', tema === 'dark' ? 'dark' : 'light')
});
