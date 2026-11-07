import type { SessionUser } from '../../types';
import { clearOfflineResponses } from '../api/offlineCache';

/** Chave única da sessão no localStorage. */
export const SESSION_KEY = 'maispedido_session';

/** Marca que a última requisição levou 401 e a sessão precisa ser refeita. */
export const SESSION_EXPIRED_KEY = 'maispedido_session_expired';

/** Avisa o React (e outras abas) que a sessão mudou fora do ciclo de render. */
const SESSION_EVENT_NAME = 'maispedido:session';

function isSessionUser(value: unknown): value is SessionUser {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.token === 'string' &&
    candidate.token.length > 0 &&
    typeof candidate.email === 'string'
  );
}

function emitSessionChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EVENT_NAME));
}

/** Lê a sessão persistida sem nunca lançar: dado corrompido é descartado. */
export function getStoredSession(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isSessionUser(parsed)) return parsed;
    window.localStorage.removeItem(SESSION_KEY);
    return null;
  } catch {
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      /* armazenamento indisponível: segue sem sessão */
    }
    return null;
  }
}

export function getStoredToken(): string {
  return getStoredSession()?.token ?? '';
}

/** Grava a sessão. Retorna false quando o navegador bloqueia o armazenamento. */
export function setStoredSession(session: SessionUser): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* modo privado ou cota cheia: a sessão vale só para esta aba */
  }
  emitSessionChange();
  return true;
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    /* nada a limpar */
  }
  // As cópias das leituras da API (uso sem conexão) são da conta que saiu.
  void clearOfflineResponses();
  emitSessionChange();
}

/** Marca a expiração para que a tela de login explique o motivo do redirect. */
export function markSessionExpired() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_EXPIRED_KEY, '1');
  } catch {
    /* sem sessionStorage: a mensagem simplesmente não aparece */
  }
}

export function wasSessionExpired() {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SESSION_EXPIRED_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearSessionExpired() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_EXPIRED_KEY);
  } catch {
    /* nada a limpar */
  }
}

/** Assina mudanças de sessão (inclusive as disparadas pela camada de API). */
export function subscribeToSessionChanges(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SESSION_KEY) listener();
  };
  window.addEventListener(SESSION_EVENT_NAME, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SESSION_EVENT_NAME, listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Para onde ir logo depois de entrar. A tela de login redireciona assim que a sessão aparece, antes de qualquer
 * outra navegação; por isso quem acabou de se cadastrar precisa avisar antes de abrir a sessão.
 */
let afterSignIn = '/dashboard';
export const setAfterSignIn = (path: string) => {
  afterSignIn = path;
};
export const getAfterSignIn = () => afterSignIn;

/** Nome da loja digitado no cadastro: o onboarding não pergunta de novo. */
let signupBusinessName = '';
export const setSignupBusinessName = (name: string) => {
  signupBusinessName = name;
};
export const getSignupBusinessName = () => signupBusinessName;
