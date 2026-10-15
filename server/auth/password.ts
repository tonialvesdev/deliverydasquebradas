import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const PREFIX = 'scrypt';
const KEY_LENGTH = 64;

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const digest = scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return `${PREFIX}$${salt}$${digest}`;
}

export function verifyPassword(password: string, stored: string | undefined) {
  if (!stored) return false;
  const [prefix, salt, digest] = stored.split('$');
  if (prefix !== PREFIX || !salt || !digest) return stored === password;
  try {
    const expected = Buffer.from(digest, 'hex');
    const received = scryptSync(password, salt, expected.length);
    return expected.length === received.length && timingSafeEqual(expected, received);
  } catch {
    return false;
  }
}

export function passwordNeedsUpgrade(stored: string | undefined) {
  return Boolean(stored && !stored.startsWith(`${PREFIX}$`));
}
