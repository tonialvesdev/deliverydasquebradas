import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAppSession } from '../context/session';
import { getAfterSignIn, wasSessionExpired } from '../services/session/store';

/**
 * Protege as rotas privadas.
 * Sem sessão válida, manda para o login com o motivo — em vez de renderizar uma
 * tela que não consegue carregar nada e não oferece saída.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user } = useAppSession();
  const location = useLocation();

  useEffect(() => {
    if (!user) document.title = 'Entrar · Delivery das Quebradas';
  }, [user]);

  if (!user) {
    // "from": depois de entrar, volta para a tela pedida (ex.: o link do lembrete do plano, /planos?pagar=crm).
    return (
      <Navigate
        to="/login"
        replace
        state={{ reason: wasSessionExpired() ? 'expired' : 'auth', from: `${location.pathname}${location.search}` }}
      />
    );
  }
  // Funcionário da equipe Delivery das Quebradas não tem loja: só usa o painel de administração.
  if (user.staffRole && location.pathname !== '/admin') return <Navigate to="/admin" replace />;

  return <>{children}</>;
}

/**
 * Espelho do RequireAuth para as telas de acesso: quem já está logado não precisa
 * ver o formulário de novo.
 */
export function RedirectIfAuthenticated({ children }: { children: React.ReactNode }) {
  const { user } = useAppSession();
  if (user) return <Navigate to={user.staffRole ? '/admin' : getAfterSignIn()} replace />;
  return <>{children}</>;
}
