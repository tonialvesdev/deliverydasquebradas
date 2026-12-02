// Ponte mínima entre o sistema (React) e o app desktop: o tema claro/noite para a barra de título,
// o seletor de pasta das cópias de segurança, a impressão direta das comandas e o aviso de
// pedido novo quando a janela está escondida na bandeja. Também abre a janela de conexão
// (nuvem ou só este computador), usada pela tela de sem conexão, e mostra a comanda da atualização.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deliverydqDesktop', {
  avisarTema: (tema) => ipcRenderer.send('janela:tema', tema === 'dark' ? 'dark' : 'light'),
  escolherPasta: () => ipcRenderer.invoke('sistema:escolher-pasta'),
  listarImpressoras: () => ipcRenderer.invoke('impressao:listar'),
  avisarPedido: (titulo, texto) =>
    ipcRenderer.send('sistema:avisar-pedido', { titulo: String(titulo), texto: String(texto) }),
  abrirConexao: () => ipcRenderer.send('sistema:abrir-conexao'),
  verificarAtualizacoes: () => ipcRenderer.invoke('sistema:verificar-atualizacoes'),
  versao: () => ipcRenderer.invoke('sistema:versao'),
  // Comanda da atualização: o estado atual (ao abrir a tela) e cada mudança do download e da instalação.
  atualizacao: {
    estado: () => ipcRenderer.invoke('atualizacao:estado'),
    aoMudar: (callback) => {
      const ouvir = (_event, estado) => callback(estado);
      ipcRenderer.on('atualizacao:estado', ouvir);
      return () => ipcRenderer.removeListener('atualizacao:estado', ouvir);
    }
  },
  verificarImpressora: () => ipcRenderer.invoke('impressao:verificar'),
  instalarImpressora: (porta) => ipcRenderer.invoke('impressao:instalar', String(porta ?? '')),
  imprimirNaPorta: (pedido) =>
    ipcRenderer.invoke('impressao:imprimir-porta', {
      html: String(pedido?.html ?? ''),
      port: String(pedido?.port ?? ''),
      widthDots: Number(pedido?.widthDots) || 576,
      cut: String(pedido?.cut ?? ''),
      drawer: String(pedido?.drawer ?? ''),
      extraLines: Number(pedido?.extraLines) || 0,
      modo: pedido?.modo === 'esc-star' ? 'esc-star' : 'gs-v-0'
    }),
  // O que a impressão deste app sabe fazer além do básico: o sistema só oferece o que o app instalado tem.
  recursosImpressao: ['compatibilidade'],
  imprimir: (html, deviceName) =>
    ipcRenderer.invoke('impressao:imprimir', { html: String(html), deviceName: deviceName ? String(deviceName) : '' })
});
