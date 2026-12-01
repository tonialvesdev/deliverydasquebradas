import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Códigos de aplicativo autenticador (Google Authenticator, Microsoft Authenticator,
 * Authy…): HOTP (RFC 4226) e TOTP (RFC 6238) com SHA-1, 6 dígitos e passo de 30 s,
 * que é o que todos os aplicativos aceitam. Funções puras, testadas com os vetores das RFCs.
 */

export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_ISSUER = 'Delivery das Quebradas';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Base32 (RFC 4648) sem "=" no fim, como os aplicativos esperam no QR Code. */
export function base32Encode(data: Buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

/** Aceita minúsculas, espaços e "=" (quem digita o segredo à mão costuma separar em grupos). */
export function base32Decode(text: string) {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Segredo em base32 inválido.');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Segredo novo de 160 bits (o tamanho recomendado pela RFC 4226 para SHA-1). */
export const generateTotpSecret = () => randomBytes(20);

/** HOTP (RFC 4226): HMAC-SHA1 do contador, truncamento dinâmico e os últimos dígitos. */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha1', secret).update(message).digest();
  const offset = hash[hash.length - 1] & 0x0f;
  const binary = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
}

/** Passo de 30 s do instante informado (o "T" da RFC 6238). */
export const totpStep = (timeMs: number) => Math.floor(timeMs / 1000 / TOTP_PERIOD_SECONDS);

export const totp = (secret: Buffer, timeMs = Date.now(), digits = TOTP_DIGITS) =>
  hotp(secret, totpStep(timeMs), digits);

const sameCode = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Confere o código aceitando um passo antes e um depois (relógio do celular um pouco
 * adiantado ou atrasado). Devolve o passo que bateu, ou null. Passos até `lastUsedStep`
 * são recusados: o mesmo código não serve duas vezes (anti-replay).
 */
export function matchTotp(
  secret: Buffer,
  code: string,
  timeMs = Date.now(),
  lastUsedStep = -1,
  window = 1
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(timeMs);
  // O passo atual primeiro; depois os vizinhos.
  const candidates = [
    current,
    ...Array.from({ length: window }, (_, index) => [current - index - 1, current + index + 1]).flat()
  ];
  for (const step of candidates) {
    if (step < 0 || step <= lastUsedStep) continue;
    if (sameCode(hotp(secret, step), code)) return step;
  }
  return null;
}

/** Endereço otpauth:// do QR Code. O rótulo "Delivery das Quebradas:email" identifica a conta no aplicativo. */
export function otpauthUri(secretBase32: string, account: string, issuer = TOTP_ISSUER) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS)
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
