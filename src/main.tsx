import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './context/session';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppRouter } from './router';
// Só o CSS que as páginas públicas usam (cardápio, entregador, landing): as telas do sistema carregam o
// src/styles/index.css completo junto com elas (ver src/router/index.tsx e scripts/generate-public-css.mjs).
import './styles/publico.generated.css';
import { installDialogMotion } from './utils/transicoes';
import { AtualizacaoDesktop } from './components/AtualizacaoDesktop';

// Mantém a interface em 100% quando Ctrl/Cmd é pressionado durante a rolagem.
// A roda do mouse sem modificadores continua rolando a página normalmente.
window.addEventListener(
  'wheel',
  (event) => {
    if (event.ctrlKey || event.metaKey) event.preventDefault();
  },
  { passive: false }
);

// No app desktop a janela real já tem barra e moldura: o painel não desenha a "janela" dele (ver acabamento.css).
if (window.deliverydqDesktop) document.documentElement.dataset.desktop = '';

// Modais e gavetas abrem a partir do ponto clicado.
installDialogMotion();

/**
 * Conteúdo da aplicação. Fica separado do ErrorBoundary de propósito:
 * um boundary não captura erro lançado por ele mesmo, só pelos filhos.
 */
function AppContent() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <AppRouter />
      </BrowserRouter>
    </SessionProvider>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <AppContent />
      {/* App do computador: a comanda da atualização aparece por cima de qualquer tela. */}
      <AtualizacaoDesktop />
    </ErrorBoundary>
  );
}

// Sistema na nuvem: guarda os arquivos da tela para abrir mesmo sem internet (scripts/sw-template.js).
// Só em HTTPS (ou localhost para testar o build): o app desktop no modo "só este computador" usa uma
// porta nova a cada abertura e não precisa disso.
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
) {
  // Sem esperar o evento "load": no painel ele demora (mapas, fontes externas) e, se a internet cair
  // antes disso, a tela nunca chegaria a ser guardada.
  const registrar = () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  // Cardápio, acompanhamento e link do entregador: quem abre é cliente, que não precisa do sistema sem internet.
  // O download de todos os arquivos fica para depois que a página terminou de carregar, sem disputar a banda com ela.
  if (/^\/(pedido|entregador)\//.test(window.location.pathname)) {
    const agendar = () => window.setTimeout(registrar, 5000);
    if (document.readyState === 'complete') agendar();
    else window.addEventListener('load', agendar, { once: true });
  } else {
    registrar();
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
