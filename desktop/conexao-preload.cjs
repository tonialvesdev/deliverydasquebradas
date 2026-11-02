// Ponte da janela "Conexão" (desktop/conexao.html): ler a escolha atual e salvar uma nova.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('conexao', {
  ler: () => ipcRenderer.invoke('conexao:ler'),
  salvar: (escolha) =>
    ipcRenderer.invoke('conexao:salvar', {
      mode: escolha?.mode === 'cloud' ? 'cloud' : 'local',
      cloudUrl: String(escolha?.cloudUrl ?? '')
    })
});
