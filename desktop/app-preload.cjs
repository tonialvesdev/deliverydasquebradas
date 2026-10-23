// Ponte mínima entre o sistema (React) e o app desktop: o tema claro/noite para a barra de título
// e o seletor de pasta das cópias de segurança.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maispedidoDesktop', {
  avisarTema: (tema) => ipcRenderer.send('janela:tema', tema === 'dark' ? 'dark' : 'light'),
  escolherPasta: () => ipcRenderer.invoke('sistema:escolher-pasta')
});
