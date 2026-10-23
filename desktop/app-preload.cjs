// Ponte mínima entre o sistema (React) e o app desktop: o tema claro/noite para a barra de título,
// o seletor de pasta das cópias de segurança e a impressão direta das comandas.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('maispedidoDesktop', {
  avisarTema: (tema) => ipcRenderer.send('janela:tema', tema === 'dark' ? 'dark' : 'light'),
  escolherPasta: () => ipcRenderer.invoke('sistema:escolher-pasta'),
  listarImpressoras: () => ipcRenderer.invoke('impressao:listar'),
  imprimir: (html, deviceName) => ipcRenderer.invoke('impressao:imprimir', { html: String(html), deviceName: deviceName ? String(deviceName) : '' })
});
