/**
 * Licença do uso sem internet (o servidor emite em server/services/offlineLicense.ts; o app confere em
 * src/services/offlineLicense.ts). Aqui ficam o formato e a regra, iguais nos dois lados.
 */

/** Horas que a loja pode trabalhar sem falar com o servidor. */
export const OFFLINE_LICENSE_HOURS = 72;
/** Folga para pequenas diferenças entre o relógio do computador e o do servidor. */
export const CLOCK_TOLERANCE_MS = 10 * 60_000;

export interface OfflineLicensePayload {
  v: 1;
  userId: string;
  businessId: string;
  status: 'active' | 'blocked';
  /** Hora do servidor quando emitiu (ms). */
  issuedAt: number;
  /** Até quando o uso sem internet vale (ms). */
  validUntil: number;
}

const toBase64Url = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const base64UrlToBytes = (value: string) => {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

export const encodeLicensePayload = (payload: OfflineLicensePayload) => toBase64Url(JSON.stringify(payload));

export function decodeLicense(
  license: string
): { payload: OfflineLicensePayload; data: string; signature: string } | null {
  const [data, signature, extra] = license.split('.');
  if (!data || !signature || extra !== undefined) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(data))) as OfflineLicensePayload;
    if (
      payload?.v !== 1 ||
      typeof payload.userId !== 'string' ||
      typeof payload.issuedAt !== 'number' ||
      typeof payload.validUntil !== 'number' ||
      (payload.status !== 'active' && payload.status !== 'blocked')
    )
      return null;
    return { payload, data, signature };
  } catch {
    return null;
  }
}

export type LicenseVerdict =
  | { ok: true; validUntil: number }
  | { ok: false; reason: 'missing' | 'invalid' | 'other-user' | 'blocked' | 'expired' | 'clock' };

/**
 * Pode usar sem internet agora? `lastServerTime` é a hora mais recente que o servidor informou: se o relógio do
 * computador estiver antes dela, alguém voltou o relógio para esticar a licença.
 */
export function evaluateLicense(
  payload: OfflineLicensePayload | null,
  input: { userId: string; now: number; lastServerTime: number }
): LicenseVerdict {
  if (!payload) return { ok: false, reason: 'missing' };
  if (payload.userId !== input.userId) return { ok: false, reason: 'other-user' };
  if (payload.status === 'blocked') return { ok: false, reason: 'blocked' };
  if (input.now < Math.max(payload.issuedAt, input.lastServerTime) - CLOCK_TOLERANCE_MS)
    return { ok: false, reason: 'clock' };
  if (input.now > payload.validUntil) return { ok: false, reason: 'expired' };
  return { ok: true, validUntil: payload.validUntil };
}

export const LICENSE_MESSAGES: Record<Exclude<LicenseVerdict, { ok: true }>['reason'], string> = {
  missing: 'Para usar sem internet, conecte-se uma vez para liberar este computador.',
  invalid: 'A liberação para uso sem internet deste computador não é válida. Conecte-se à internet para continuar.',
  'other-user': 'Para usar sem internet, conecte-se uma vez com esta conta.',
  blocked: 'O acesso desta conta está suspenso. Regularize a assinatura para voltar a usar o sistema.',
  expired: `O sistema está há mais de ${OFFLINE_LICENSE_HOURS} horas sem falar com o servidor (ou o plano venceu). Conecte-se à internet para continuar.`,
  clock: 'O relógio deste computador está atrasado. Acerte a data e a hora ou conecte-se à internet para continuar.'
};
