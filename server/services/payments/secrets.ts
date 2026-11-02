import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { deriveSecretKey } from '../../auth/session';

/**
 * Credenciais dos gateways de pagamento de cada loja (token do Mercado Pago, chave do Asaas,
 * segredos dos webhooks) vão para o banco criptografadas com AES-256-GCM, como o token da
 * Focus NFe. A chave é derivada do segredo de sessão: o app desktop não tem .env.
 */
const key = () => deriveSecretKey('payment-gateway');

export function encryptSecret(plain: string) {
  if (!plain) return undefined;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
}

/** Valor ilegível (o segredo de sessão mudou): volta vazio e o painel pede para informar de novo. */
export function decryptSecret(value?: string) {
  if (!value) return '';
  try {
    const [iv, tag, encrypted] = value.split('.');
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** Como o painel vê uma credencial: só os 4 últimos caracteres. */
export const secretHint = (value: string) => (value ? `••••${value.slice(-4)}` : '');
