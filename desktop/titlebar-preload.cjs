// Ponte entre a barra de título (titlebar.html) e o processo principal: só os comandos da janela.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('janela', {
  plataforma: process.platform,
  minimizar: () => ipcRenderer.send('janela:minimizar'),
  alternarMaximizar: () => ipcRenderer.send('janela:alternar-maximizar'),
  fechar: () => ipcRenderer.send('janela:fechar'),
  aoMudarEstado: (callback) => ipcRenderer.on('janela:estado', (_event, estado) => callback(estado)),
  aoMudarTema: (callback) => ipcRenderer.on('janela:tema', (_event, tema) => callback(tema))
});
