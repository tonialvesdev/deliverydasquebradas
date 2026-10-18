import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './context/session';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppRouter } from './router';
import './styles.css';
import './motion.css';
// CSS da tela de processamento junto do bundle principal: são poucas regras e
// evita um <link> extra quando a rota é dividida em outro pedaço.
import './processing.css';
// O tema final vem por último para que os tokens e acabamentos do produto
// prevaleçam também nas telas menores e carregadas sob demanda.
import './theme.css';

// Mantém a interface em 100% quando Ctrl/Cmd é pressionado durante a rolagem.
// A roda do mouse sem modificadores continua rolando a página normalmente.
window.addEventListener('wheel', (event) => {
  if (event.ctrlKey || event.metaKey) event.preventDefault();
}, { passive: false });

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

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
