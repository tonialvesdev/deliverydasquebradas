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

/**
 * Várias lojas na mesma conta: qual loja está aberta NESTE aparelho (vai em toda requisição no cabeçalho
 * x-store-id). Vazio = a loja principal. O servidor só aceita loja do próprio dono.
 */
const storeKey = (userId: string) => `maispedido_store:${userId}`;
export function getActiveStore(): string {
  const userId = getStoredSession()?.id;
  if (!userId || typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(storeKey(userId)) ?? '';
  } catch {
    return '';
  }
}
export function setActiveStore(storeId: string) {
  const userId = getStoredSession()?.id;
  if (!userId || typeof window === 'undefined') return;
  try {
    if (storeId) window.localStorage.setItem(storeKey(userId), storeId);
    else window.localStorage.removeItem(storeKey(userId));
  } catch {
    /* armazenamento indisponível: fica na loja principal */
  }
}

/** Cabeçalhos de login (token e loja aberta) para as chamadas que não passam pelo cliente da API. */
export function authHeaders(token = getStoredToken()): Record<string, string> {
  const store = getActiveStore();
  return { ...(token ? { 'x-session-token': token } : {}), ...(store ? { 'x-store-id': store } : {}) };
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

/**
 * Dados da loja guardados no computador (cópias de pedidos com nome e telefone de clientes, cardápio, áreas de
 * entrega, alertas). Saem junto com a conta: num computador usado por mais de uma loja, nada da anterior fica.
 * Ficam as preferências do aparelho (impressora, tema, posição dos avisos), o rascunho do PDV e a fila de pedidos
 * feitos sem internet que ainda não subiram: apagar a fila perderia vendas, e ela sobe quando a loja entrar de novo.
 */
const BUSINESS_DATA_KEYS = [
  /^maispedido_pdv_.+_(orders_cache|orders)$/,
  /^maispedido:menu-(products|categories):/,
  /^maispedido_(delivery_areas|store_address|order_alerts|order_notifications)_/,
  /^maispedido_offline_license$/
];

export function clearBusinessData(storage: Storage = window.localStorage) {
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '');
    for (const key of keys) if (BUSINESS_DATA_KEYS.some((pattern) => pattern.test(key))) storage.removeItem(key);
  } catch {
    /* armazenamento bloqueado: nada a limpar */
  }
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    /* nada a limpar */
  }
  // As cópias das leituras da API (uso sem conexão), os dados da loja e a licença offline são da conta que saiu.
  void clearOfflineResponses();
  clearBusinessData();
  emitSessionChange();
}

/**
 * Acesso de suporte: a sessão do administrador fica guardada enquanto ele está na conta do cliente e volta ao
 * sair (ou quando o acesso de 2 horas acaba). Os dados da loja do cliente guardados no computador saem junto.
 */
const SUPPORT_RETURN_KEY = 'maispedido_session_suporte_volta';

export function enterSupportSession(client: Omit<SessionUser, 'token' | 'support'>, token: string, expiresAt: string) {
  const admin = getStoredSession();
  if (!admin || admin.support) return false;
  try {
    window.localStorage.setItem(SUPPORT_RETURN_KEY, JSON.stringify(admin));
  } catch {
    return false;
  }
  void clearOfflineResponses();
  clearBusinessData();
  return setStoredSession({ ...client, token, support: { expiresAt } });
}

/** Sai da conta do cliente e volta para a do administrador. Devolve false se não havia acesso de suporte. */
export function leaveSupportSession(): boolean {
  if (typeof window === 'undefined') return false;
  let admin: unknown = null;
  try {
    admin = JSON.parse(window.localStorage.getItem(SUPPORT_RETURN_KEY) || 'null');
    window.localStorage.removeItem(SUPPORT_RETURN_KEY);
  } catch {
    admin = null;
  }
  if (!isSessionUser(admin)) return false;
  void clearOfflineResponses();
  clearBusinessData();
  setStoredSession(admin);
  return true;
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
