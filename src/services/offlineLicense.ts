import { getStoredSession } from './session/store';
import {
  base64UrlToBytes,
  decodeLicense,
  evaluateLicense,
  LICENSE_MESSAGES,
  type LicenseVerdict,
  type OfflineLicensePayload
} from '../utils/licencaOffline';

/**
 * Licença do uso sem internet neste computador (regras em src/utils/licencaOffline.ts).
 * O painel busca uma licença nova ao abrir e de tempos em tempos; as cópias guardadas (offlineCache) e a fila de
 * pedidos offline só são usadas enquanto ela vale. Conta bloqueada: a licença vem "blocked" e as cópias são apagadas.
 */

const STORAGE_KEY = 'deliverydq_offline_license';
export const OFFLINE_BLOCKED_EVENT = 'deliverydq:offline-blocked';

type Stored = { license: string; publicKey: string; lastServerTime: number };

function read(): Stored | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as Stored | null;
    return value && typeof value.license === 'string' && typeof value.publicKey === 'string' ? value : null;
  } catch {
    return null;
  }
}

function write(value: Stored | null) {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Armazenamento bloqueado: sem licença guardada, o uso sem internet simplesmente não abre.
  }
}

/** Guarda a licença que o servidor acabou de emitir. Devolve o conteúdo dela. */
export function storeOfflineLicense(input: { license: string; publicKey: string; serverTime: number }) {
  const decoded = decodeLicense(input.license);
  if (!decoded) return null;
  const previous = read();
  write({
    license: input.license,
    publicKey: input.publicKey,
    // A hora do servidor só anda para frente: é ela que denuncia o relógio do computador voltado para trás.
    lastServerTime: Math.max(previous?.lastServerTime ?? 0, input.serverTime)
  });
  return decoded.payload;
}

export const clearOfflineLicense = () => write(null);

/** A assinatura confere com a chave do servidor? Sem WebCrypto (página sem HTTPS), confia só nas datas. */
async function signatureValid(stored: Stored, data: string, signature: string) {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle) return true;
  try {
    const key = await subtle.importKey('raw', base64UrlToBytes(stored.publicKey), { name: 'Ed25519' }, false, [
      'verify'
    ]);
    return await subtle.verify('Ed25519', key, base64UrlToBytes(signature), new TextEncoder().encode(data));
  } catch {
    // Navegador sem Ed25519 (muito antigo): confia só nas datas, como sem WebCrypto.
    return true;
  }
}

/** Pode usar o sistema sem internet agora, com esta conta? */
export async function offlineVerdict(userId: string, now = Date.now()): Promise<LicenseVerdict> {
  const stored = read();
  const decoded = stored ? decodeLicense(stored.license) : null;
  if (!stored || !decoded) return { ok: false, reason: stored ? 'invalid' : 'missing' };
  if (!(await signatureValid(stored, decoded.data, decoded.signature))) return { ok: false, reason: 'invalid' };
  return evaluateLicense(decoded.payload, { userId, now, lastServerTime: stored.lastServerTime });
}

/** Mensagem para a tela quando o uso sem internet foi negado; também avisa a tela de bloqueio. */
export function offlineDenied(reason: Exclude<LicenseVerdict, { ok: true }>['reason']) {
  const message = LICENSE_MESSAGES[reason];
  if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent(OFFLINE_BLOCKED_EVENT, { detail: { reason, message } }));
  return message;
}

/** Para quem vai trabalhar sem internet (fila de pedidos do PDV): lança o motivo se não pode. */
export async function assertOfflineAllowed() {
  const verdict = await offlineVerdict(getStoredSession()?.id ?? '');
  if (!verdict.ok) throw new Error(offlineDenied(verdict.reason));
}

export type { OfflineLicensePayload };
