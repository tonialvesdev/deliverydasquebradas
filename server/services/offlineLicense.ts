import { createPrivateKey, createPublicKey, sign, type KeyObject } from 'node:crypto';
import type { AccessSummary } from '../../src/types';
import {
  OFFLINE_LICENSE_HOURS,
  encodeLicensePayload,
  type OfflineLicensePayload
} from '../../src/utils/licencaOffline';
import { deriveSecretKey } from '../auth/session';

/**
 * Licença para o uso sem internet. O painel e o PDV só funcionam offline enquanto têm uma licença válida assinada
 * por este servidor: até OFFLINE_LICENSE_HOURS depois da última conexão, e nunca além do fim do plano pago (ou do
 * teste grátis). Conta bloqueada recebe uma licença "blocked", e o app apaga as cópias guardadas no computador.
 *
 * Assinatura Ed25519 com chave derivada do segredo de sessão: nada novo para guardar, e trocar o segredo invalida
 * as licenças junto com as sessões. O navegador só tem a chave pública: editar a licença guardada invalida a assinatura.
 */

let cached: { privateKey: KeyObject; publicKey: string } | null = null;

/** PKCS#8 de uma chave Ed25519 a partir da semente de 32 bytes (prefixo fixo da RFC 8410). */
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

function keys() {
  if (cached) return cached;
  const seed = deriveSecretKey('offline-license').subarray(0, 32);
  const privateKey = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8'
  });
  // A chave pública "crua" (32 bytes) são os últimos bytes do SPKI.
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  cached = { privateKey, publicKey: Buffer.from(spki.subarray(spki.length - 32)).toString('base64url') };
  return cached;
}

/** Fim do direito de uso pago (ou do teste grátis), quando a cobrança está ligada. */
function paidUntil(access: AccessSummary) {
  if (!access.enforced || access.isAdmin) return Infinity;
  const end = access.planStatus === 'trial' ? access.trialEndsAt : access.planEndsAt;
  const time = end ? Date.parse(end) : NaN;
  return Number.isFinite(time) ? time : Infinity;
}

export function issueOfflineLicense(
  input: { userId: string; businessId: string; access: AccessSummary },
  now = Date.now()
) {
  const blocked = input.access.enforced && !input.access.features.includes('operations');
  const payload: OfflineLicensePayload = {
    v: 1,
    userId: input.userId,
    businessId: input.businessId,
    status: blocked ? 'blocked' : 'active',
    issuedAt: now,
    validUntil: blocked ? now : Math.min(now + OFFLINE_LICENSE_HOURS * 3_600_000, paidUntil(input.access))
  };
  const data = encodeLicensePayload(payload);
  const signature = sign(null, Buffer.from(data, 'utf8'), keys().privateKey).toString('base64url');
  return { license: `${data}.${signature}`, publicKey: keys().publicKey, payload };
}

/** Para os testes: a troca do segredo de sessão gera outra chave. */
export function resetOfflineLicenseKeys() {
  cached = null;
}
