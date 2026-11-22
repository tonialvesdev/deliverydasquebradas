// Ponte mínima da aba WhatsApp (WhatsApp Web) com o painel ao lado: avisa qual conversa está aberta (o nome ou o
// número no topo da conversa) e quando alguém da loja começa a digitar nela, para o robô pausar na hora.
// Só lê o que está na tela; não lê mensagens nem envia nada.
const { ipcRenderer } = require('electron');

let conversaAtual = '';

function nomeDaConversa() {
  const topo = document.querySelector('#main header');
  if (!topo) return '';
  const comTitulo = topo.querySelector('span[dir="auto"][title]');
  const texto = comTitulo?.getAttribute('title') || topo.querySelector('span[dir="auto"]')?.textContent || '';
  return texto.trim().slice(0, 120);
}

setInterval(() => {
  const nome = nomeDaConversa();
  if (nome === conversaAtual) return;
  conversaAtual = nome;
  ipcRenderer.send('whatsapp:conversa', { nome });
}, 800);

let ultimoAviso = 0;
document.addEventListener(
  'keydown',
  (evento) => {
    const alvo = evento.target;
    if (!(alvo instanceof Element) || !alvo.closest('#main footer')) return;
    // Só teclas que escrevem (letra, número, espaço, apagar, Enter).
    if (evento.key.length !== 1 && evento.key !== 'Backspace' && evento.key !== 'Enter') return;
    const agora = Date.now();
    if (agora - ultimoAviso < 3000) return;
    ultimoAviso = agora;
    ipcRenderer.send('whatsapp:digitando', { nome: conversaAtual || nomeDaConversa() });
  },
  true
);
