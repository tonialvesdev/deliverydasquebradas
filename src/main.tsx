import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './context/session';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppRouter } from './router';
// Todo o CSS global, na ordem da cascata: ver src/styles/index.css.
import './styles/index.css';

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
