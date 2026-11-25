import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Sessão por token assinado (HMAC-SHA256).
 *
 * O token carrega apenas o id do usuário e a expiração, assinados com um segredo
 * do servidor. Isso substitui o mapa em memória, que derrubava todos os logins a
 * cada reinício da API.
 *
 * O segredo vem de SESSION_SECRET. Sem essa variável, geramos um arquivo local
 * (.session-secret, fora do controle de versão) para que o ambiente de
 * desenvolvimento também sobreviva aos reinícios.
 */
const DEFAULT_TTL_DAYS = 30;
const TOKEN_VERSION = 'v1';
const secretFile = path.resolve(
  process.env.MAISPEDIDO_SESSION_SECRET_FILE || path.join(process.cwd(), '.session-secret')
);

let cachedSecret: Buffer | null = null;
let cachedWarning: string | null = null;

/** Aviso de configuração para o servidor registrar ao subir. */
export function getSessionConfigWarning(): string | null {
  getSecret();
  return cachedWarning;
}

function ttlSeconds() {
  const days = Number(process.env.SESSION_TTL_DAYS);
  const effective = Number.isFinite(days) && days > 0 ? days : DEFAULT_TTL_DAYS;
  return Math.round(effective * 24 * 60 * 60);
}

function getSecret(): Buffer {
  if (cachedSecret) return cachedSecret;

  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    cachedSecret = Buffer.from(fromEnv, 'utf8');
    return cachedSecret;
  }
  if (fromEnv) {
    cachedWarning =
      'SESSION_SECRET tem menos de 16 caracteres e foi ignorado. Gere um valor longo, como "openssl rand -hex 32".';
  }

  try {
    if (existsSync(secretFile)) {
      const saved = readFileSync(secretFile, 'utf8').trim();
      if (saved.length >= 16) {
        cachedSecret = Buffer.from(saved, 'utf8');
        return cachedSecret;
      }
    }
    const generated = randomBytes(32).toString('hex');
    // A pasta pode ainda não existir (ex.: pasta de dados nova): sem ela a gravação falhava e as sessões caíam a cada reinício.
    mkdirSync(path.dirname(secretFile), { recursive: true });
    writeFileSync(secretFile, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
    cachedWarning ??=
      'SESSION_SECRET não definido: segredo local guardado em .session-secret. Defina a variável antes de publicar.';
    cachedSecret = Buffer.from(generated, 'utf8');
  } catch (error) {
    // Sem onde persistir: cai para um segredo de processo, que vale até o próximo reinício.
    cachedWarning = `não foi possível usar .session-secret (${(error as Error).message}); as sessões caem ao reiniciar.`;
    cachedSecret = randomBytes(32);
  }
  return cachedSecret;
}

/**
 * Chave de 32 bytes derivada do segredo de sessão para outro fim (ex.: criptografar tokens
 * gravados no banco). Trocar o segredo invalida também o que foi criptografado com ela.
 */
export function deriveSecretKey(purpose: string): Buffer {
  return createHmac('sha256', getSecret()).update(`key:${purpose}`).digest();
}

const sign = (payload: string) => createHmac('sha256', getSecret()).update(payload).digest('base64url');
const encode = (value: string) => Buffer.from(value, 'utf8').toString('base64url');
const decode = (value: string) => Buffer.from(value, 'base64url').toString('utf8');

export function createSession(userId: string) {
  const now = Date.now();
  // `iat` (em milissegundos): quando a sessão começou, para derrubá-la se a senha for trocada depois.
  const payload = encode(JSON.stringify({ sub: userId, iat: now, exp: Math.floor(now / 1000) + ttlSeconds() }));
  return `${TOKEN_VERSION}.${payload}.${sign(payload)}`;
}

/** Acesso de suporte: o administrador entra na conta do cliente por no máximo 2 horas. */
export const SUPPORT_SESSION_MINUTES = 120;

/** Sessão na conta `userId` aberta pelo administrador `supportBy` (fica marcada no token, assinada). */
export function createSupportSession(userId: string, supportBy: string) {
  const now = Date.now();
  const payload = encode(
    JSON.stringify({
      sub: userId,
      iat: now,
      exp: Math.floor(now / 1000) + SUPPORT_SESSION_MINUTES * 60,
      sup: supportBy
    })
  );
  return `${TOKEN_VERSION}.${payload}.${sign(payload)}`;
}

/** Devolve o id do usuário, ou null se o token for inválido, adulterado ou expirado. */
export function getSessionUserId(token: string | undefined): string | null {
  return getSession(token)?.userId ?? null;
}

/** Usuário e início da sessão em milissegundos. */
export function getSession(token: string | undefined): { userId: string; issuedAt: number; supportBy?: string } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [version, payload, signature] = parts;
  if (version !== TOKEN_VERSION) return null;

  const expected = Buffer.from(sign(payload), 'utf8');
  const received = Buffer.from(signature, 'utf8');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

  try {
    const data = JSON.parse(decode(payload)) as { sub?: unknown; exp?: unknown; iat?: unknown; sup?: unknown };
    if (typeof data.sub !== 'string' || !data.sub) return null;
    if (typeof data.exp !== 'number' || data.exp * 1000 < Date.now()) return null;
    // Sessões criadas antes do `iat` não têm o campo e contam como antigas (0).
    return {
      userId: data.sub,
      issuedAt: typeof data.iat === 'number' ? data.iat : 0,
      ...(typeof data.sup === 'string' && data.sup ? { supportBy: data.sup } : {})
    };
  } catch {
    return null;
  }
}
