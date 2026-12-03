import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { SessionProvider, useAppSession } from '../../context/session';
import { THEME_KEY } from '../../hooks/useTheme';
import { Admin } from '../../pages/Admin';
import '../../styles/index.css';

/**
 * Central DDQ (/central): a área da equipe da plataforma, num pacote separado do gestor da loja. Usa a mesma conta
 * do gestor (mesma sessão, mesmo endereço); o servidor confere em cada chamada quem é da equipe e o que pode abrir.
 */

// Tema salvo (ou o do sistema) antes de desenhar, como no index.html do gestor.
try {
  const salvo = window.localStorage.getItem(THEME_KEY);
  const tema =
    salvo === 'dark' || salvo === 'light'
      ? salvo
      : matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  document.documentElement.dataset.theme = tema;
  document.documentElement.style.colorScheme = tema;
} catch {
  /* sem armazenamento: fica o tema claro */
}

/** Sem sessão, entra pelo login do gestor e volta para cá. */
function Central() {
  const { user } = useAppSession();
  useEffect(() => {
    if (!user) window.location.replace('/login?voltar=/central');
  }, [user]);
  if (!user) return null;
  return (
    <Routes>
      <Route path="*" element={<Admin />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <SessionProvider>
        <BrowserRouter basename="/central">
          <Central />
        </BrowserRouter>
      </SessionProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
