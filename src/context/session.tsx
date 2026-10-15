import React, { createContext, useContext } from 'react';
import { useSession } from '../hooks/useSession';

type SessionValue = ReturnType<typeof useSession>;

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const session = useSession();
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useAppSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useAppSession precisa estar dentro de <SessionProvider>.');
  return session;
}
