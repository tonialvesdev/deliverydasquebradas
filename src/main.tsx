import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './context/session';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppRouter } from './router';
// Todo o CSS global, na ordem da cascata: ver src/styles/index.css.
import './styles/index.css';
import { installDialogMotion } from './utils/transicoes';

// Mantém a interface em 100% quando Ctrl/Cmd é pressionado durante a rolagem.
// A roda do mouse sem modificadores continua rolando a página normalmente.
window.addEventListener('wheel', (event) => {
  if (event.ctrlKey || event.metaKey) event.preventDefault();
}, { passive: false });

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
    </ErrorBoundary>
  );
}

// Sistema na nuvem: guarda os arquivos da tela para abrir mesmo sem internet (scripts/sw-template.js).
// Só em HTTPS (ou localhost para testar o build): o app desktop no modo "só este computador" usa uma
// porta nova a cada abertura e não precisa disso.
if (import.meta.env.PROD && 'serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
  // Sem esperar o evento "load": no painel ele demora (mapas, fontes externas) e, se a internet cair
  // antes disso, a tela nunca chegaria a ser guardada.
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
