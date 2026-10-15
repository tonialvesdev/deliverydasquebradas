import { useEffect, useState } from 'react';
import type { SessionUser } from '../types';
import {
  clearStoredSession,
  getStoredSession,
  setStoredSession,
  subscribeToSessionChanges,
} from '../services/session/store';

/**
 * Mantém a sessão em estado React e a espelha no localStorage.
 * Escuta mudanças externas para que um 401 na camada de API — que limpa a sessão
 * direto no armazenamento — derrube o usuário aqui também.
 */
export function useSession() {
  const [user, setUser] = useState<SessionUser | null>(() => getStoredSession());

  useEffect(() => subscribeToSessionChanges(() => setUser(getStoredSession())), []);

  const signIn = (next: SessionUser) => {
    setStoredSession(next);
    setUser(next);
  };

  const signOut = () => {
    clearStoredSession();
    setUser(null);
  };

  return { user, signIn, signOut };
}
