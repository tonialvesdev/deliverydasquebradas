import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAppSession } from '../context/session';
import { getAfterSignIn, wasSessionExpired } from '../services/session/store';

/**
 * Protege as rotas privadas.
 * Sem sessão válida, manda para o login com o motivo — em vez de renderizar uma
 * tela que não consegue carregar nada e não oferece saída.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user } = useAppSession();

  useEffect(() => {
    if (!user) document.title = 'Entrar · MaisPedidos';
  }, [user]);

  if (!user) {
    return <Navigate to="/login" replace state={{ reason: wasSessionExpired() ? 'expired' : 'auth' }} />;
  }

  return <>{children}</>;
}

/**
 * Espelho do RequireAuth para as telas de acesso: quem já está logado não precisa
 * ver o formulário de novo.
 */
export function RedirectIfAuthenticated({ children }: { children: React.ReactNode }) {
  const { user } = useAppSession();
  if (user) return <Navigate to={getAfterSignIn()} replace />;
  return <>{children}</>;
}
