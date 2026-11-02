import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';
import { findOne, mutateCollection, readCollection } from '../database/repository';
import { deriveSecretKey } from './session';
import { hashPassword, verifyPassword } from './password';
import { base32Encode, generateTotpSecret, matchTotp, otpauthUri } from './totp';

/**
 * Verificação em duas etapas (2FA) por aplicativo autenticador.
 *
 * Fica numa coleção própria ("two-factor", um registro por usuário) e não no
 * cadastro do usuário: assim nenhuma rota que devolve dados do usuário vaza o
 * segredo por descuido. O segredo TOTP é guardado criptografado (AES-256-GCM) e
 * os códigos de recuperação só como hash (scrypt), como as senhas.
 *
 * O login com 2FA tem duas etapas: a senha certa gera um desafio (código aleatório
 * de 5 minutos, uso único, que não é sessão) e só o código do aplicativo, ou um
 * código de recuperação, troca o desafio por uma sessão.
 */

export interface RecoveryCode {
  hash: string;
  usedAt?: string;
}

export interface TwoFactorRecord {
  /** Igual ao id do usuário: um registro por conta. */
  id: string;
  userId: string;
  /** Segredo ativo, criptografado. Sem ele, a 2FA está desligada. */
  secretEncrypted?: string;
  enabledAt?: string;
  /** Segredo gerado na ativação, à espera do primeiro código para valer. */
  pendingSecretEncrypted?: string;
  pendingCreatedAt?: string;
  recoveryCodes: RecoveryCode[];
  /** Último passo de 30 s aceito: o mesmo código não serve duas vezes. */
  lastUsedStep?: number;
  /** Momentos (ms) dos códigos errados recentes, para o limite por conta. */
  failures?: number[];
  updatedAt: string;
}

/** Desafio do login em duas etapas. Só o hash do código fica no banco. */
export interface TwoFactorChallenge {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

const COLLECTION = 'two-factor';
const CHALLENGES = 'two-factor-challenges';
export const CHALLENGE_TTL_MS = 5 * 60_000;
/** Códigos errados num mesmo desafio antes de ele deixar de valer (aí é preciso digitar a senha de novo). */
export const MAX_CHALLENGE_ATTEMPTS = 5;
/** Códigos errados por conta numa janela, somando todos os desafios. */
export const MAX_ACCOUNT_FAILURES = 10;
export const FAILURE_WINDOW_MS = 15 * 60_000;
export const RECOVERY_CODE_COUNT = 10;
/** A ativação precisa ser confirmada em até 15 minutos. */
const PENDING_TTL_MS = 15 * 60_000;

/* ---------- criptografia do segredo ---------- */

// TWO_FACTOR_ENCRYPTION_KEY, se definida; senão, derivada do segredo de sessão (o app desktop não tem .env).
const secretKey = () => {
  const fromEnv = process.env.TWO_FACTOR_ENCRYPTION_KEY?.trim();
  return fromEnv ? createHash('sha256').update(fromEnv).digest() : deriveSecretKey('two-factor-totp');
};

function encryptSecret(secret: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
}

/** Segredo ilegível (a chave mudou) volta null: o código do aplicativo para de bater, mas os de recuperação continuam valendo. */
function decryptSecret(value?: string): Buffer | null {
  if (!value) return null;
  try {
    const [iv, tag, encrypted] = value.split('.');
    const decipher = createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]);
  } catch {
    return null;
  }
}

/* ---------- códigos de recuperação ---------- */

// Sem 0/o, 1/l/i: fica fácil de copiar do papel.
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** "abcde-fghjk": 10 caracteres (~50 bits), guardados com scrypt. */
function newRecoveryCode() {
  const chars = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join('');
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** Gera os códigos: o texto vai para a tela (uma vez só) e o hash para o banco. */
function generateRecoveryCodes() {
  const plain = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  return { plain, stored: plain.map((code) => ({ hash: hashPassword(normalizeRecovery(code)) })) };
}

const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');

/** O que a pessoa digitou: 6 dígitos é código do aplicativo; 10 letras/números, de recuperação. */
export function codeKind(input: string): { kind: 'totp' | 'recovery'; code: string } | null {
  const digits = input.replace(/[\s-]/g, '');
  if (/^\d{6}$/.test(digits)) return { kind: 'totp', code: digits };
  const recovery = normalizeRecovery(input);
  if (recovery.length === 10) return { kind: 'recovery', code: recovery };
  return null;
}

/* ---------- leitura ---------- */

export const twoFactorRecord = (userId: string) => findOne<TwoFactorRecord>(COLLECTION, userId);

export const isTwoFactorActive = (
  record: TwoFactorRecord | undefined
): record is TwoFactorRecord & { secretEncrypted: string } => Boolean(record?.secretEncrypted);

export async function twoFactorEnabled(userId: string) {
  return isTwoFactorActive(await twoFactorRecord(userId));
}

/** Situação para a tela de Segurança (nunca inclui segredo nem hash). */
export async function twoFactorStatus(userId: string) {
  const record = await twoFactorRecord(userId);
  const enabled = isTwoFactorActive(record);
  return {
    enabled,
    enabledAt: enabled ? record.enabledAt : undefined,
    recoveryRemaining: enabled ? record.recoveryCodes.filter((item) => !item.usedAt).length : 0,
    /** O segredo não abre mais (chave do servidor trocada): só os códigos de recuperação funcionam. */
    secretUnreadable: enabled ? decryptSecret(record.secretEncrypted) === null : false
  };
}

/** Ids das contas com 2FA ligada (para a lista do administrador). */
export async function usersWithTwoFactor() {
  return new Set(
    (await readCollection<TwoFactorRecord>(COLLECTION)).filter(isTwoFactorActive).map((item) => item.userId)
  );
}

/* ---------- ativação e desativação ---------- */

const blankRecord = (userId: string, now: Date): TwoFactorRecord => ({
  id: userId,
  userId,
  recoveryCodes: [],
  updatedAt: now.toISOString()
});

async function saveRecord(userId: string, change: (current: TwoFactorRecord) => TwoFactorRecord | null) {
  return mutateCollection<TwoFactorRecord, TwoFactorRecord>(COLLECTION, (items) => {
    const index = items.findIndex((item) => item.id === userId);
    const next = change(index >= 0 ? items[index] : blankRecord(userId, new Date()));
    if (!next) return null;
    const list = [...items];
    if (index >= 0) list[index] = next;
    else list.push(next);
    return { items: list, result: next };
  });
}

/**
 * Começa a ativação: gera o segredo e devolve o texto (base32) e o endereço do QR Code.
 * Só passa a valer depois de confirmado com um código (confirmSetup).
 */
export async function startSetup(
  userId: string,
  email: string,
  now = new Date()
): Promise<{ secret: string; uri: string } | { error: string }> {
  const secret = generateTotpSecret();
  const saved = await saveRecord(userId, (current) =>
    isTwoFactorActive(current)
      ? null
      : {
          ...current,
          pendingSecretEncrypted: encryptSecret(secret),
          pendingCreatedAt: now.toISOString(),
          updatedAt: now.toISOString()
        }
  );
  if (!saved) return { error: 'A verificação em duas etapas já está ativa.' };
  const text = base32Encode(secret);
  return { secret: text, uri: otpauthUri(text, email) };
}

/** Confirma a ativação com o primeiro código do aplicativo e devolve os códigos de recuperação (mostrados uma vez). */
export async function confirmSetup(
  userId: string,
  code: string,
  now = new Date()
): Promise<{ recoveryCodes: string[] } | { error: string }> {
  const record = await twoFactorRecord(userId);
  if (isTwoFactorActive(record)) return { error: 'A verificação em duas etapas já está ativa.' };
  const pending = decryptSecret(record?.pendingSecretEncrypted);
  if (
    !record ||
    !pending ||
    !record.pendingCreatedAt ||
    now.getTime() - Date.parse(record.pendingCreatedAt) > PENDING_TTL_MS
  ) {
    return { error: 'A ativação expirou. Comece de novo para gerar um QR Code novo.' };
  }
  const step = matchTotp(pending, code.replace(/\s/g, ''), now.getTime());
  if (step === null)
    return {
      error: 'Código incorreto. Confira o horário do celular e digite o código que aparece agora no aplicativo.'
    };
  const codes = generateRecoveryCodes();
  const saved = await saveRecord(userId, (current) =>
    current.pendingSecretEncrypted !== record.pendingSecretEncrypted
      ? null
      : {
          id: userId,
          userId,
          secretEncrypted: current.pendingSecretEncrypted,
          enabledAt: now.toISOString(),
          recoveryCodes: codes.stored,
          lastUsedStep: step,
          failures: [],
          updatedAt: now.toISOString()
        }
  );
  if (!saved) return { error: 'A ativação mudou enquanto você confirmava. Comece de novo.' };
  return { recoveryCodes: codes.plain };
}

/** Desliga a 2FA (a rota confere senha e código antes). */
export async function disableTwoFactor(userId: string) {
  return mutateCollection<TwoFactorRecord, boolean>(COLLECTION, (items) => {
    const next = items.filter((item) => item.id !== userId);
    return next.length === items.length ? null : { items: next, result: true };
  });
}

/* ---------- conferência do código ---------- */

export type CodeCheck =
  | { ok: true; method: 'totp' | 'recovery'; recoveryRemaining: number }
  | { ok: false; reason: 'invalid' | 'not_enabled' }
  | { ok: false; reason: 'blocked'; retryAfterMs: number };

const recentFailures = (record: TwoFactorRecord, nowMs: number) =>
  (record.failures ?? []).filter((time) => nowMs - time < FAILURE_WINDOW_MS);

/** Milissegundos até a conta poder tentar de novo (0 se liberada). */
export function accountBlockedFor(record: TwoFactorRecord, nowMs = Date.now()) {
  const failures = recentFailures(record, nowMs);
  return failures.length >= MAX_ACCOUNT_FAILURES ? FAILURE_WINDOW_MS - (nowMs - failures[0]) : 0;
}

async function recordFailure(userId: string, nowMs: number) {
  await saveRecord(userId, (current) =>
    isTwoFactorActive(current)
      ? { ...current, failures: [...recentFailures(current, nowMs), nowMs].slice(-MAX_ACCOUNT_FAILURES * 2) }
      : null
  );
}

/**
 * Confere o código do aplicativo (6 dígitos) ou um de recuperação. O passo aceito e o
 * código de recuperação usado são gravados na mesma transação que confere se ainda
 * estavam livres: duas requisições com o mesmo código não passam as duas.
 */
export async function verifySecondFactor(userId: string, input: string, now = new Date()): Promise<CodeCheck> {
  const nowMs = now.getTime();
  const record = await twoFactorRecord(userId);
  if (!isTwoFactorActive(record)) return { ok: false, reason: 'not_enabled' };
  const blocked = accountBlockedFor(record, nowMs);
  if (blocked) return { ok: false, reason: 'blocked', retryAfterMs: blocked };

  const parsed = codeKind(input);
  if (parsed?.kind === 'totp') {
    const secret = decryptSecret(record.secretEncrypted);
    const step = secret ? matchTotp(secret, parsed.code, nowMs, record.lastUsedStep ?? -1) : null;
    if (step !== null) {
      const saved = await saveRecord(userId, (current) =>
        isTwoFactorActive(current) && step > (current.lastUsedStep ?? -1)
          ? { ...current, lastUsedStep: step, failures: [], updatedAt: now.toISOString() }
          : null
      );
      if (saved)
        return {
          ok: true,
          method: 'totp',
          recoveryRemaining: saved.recoveryCodes.filter((item) => !item.usedAt).length
        };
    }
  } else if (parsed?.kind === 'recovery') {
    // scrypt é lento de propósito: a conferência acontece fora da transação, que só marca o código como usado.
    const match = record.recoveryCodes.find((item) => !item.usedAt && verifyPassword(parsed.code, item.hash));
    if (match) {
      const saved = await saveRecord(userId, (current) => {
        const index = current.recoveryCodes.findIndex((item) => item.hash === match.hash && !item.usedAt);
        if (!isTwoFactorActive(current) || index < 0) return null;
        const recoveryCodes = [...current.recoveryCodes];
        recoveryCodes[index] = { ...recoveryCodes[index], usedAt: now.toISOString() };
        return { ...current, recoveryCodes, failures: [], updatedAt: now.toISOString() };
      });
      if (saved)
        return {
          ok: true,
          method: 'recovery',
          recoveryRemaining: saved.recoveryCodes.filter((item) => !item.usedAt).length
        };
    }
  }
  await recordFailure(userId, nowMs);
  return { ok: false, reason: 'invalid' };
}

/** Troca os códigos de recuperação (exige um código válido, conferido pela rota). */
export async function regenerateRecoveryCodes(userId: string, now = new Date()) {
  const codes = generateRecoveryCodes();
  const saved = await saveRecord(userId, (current) =>
    isTwoFactorActive(current) ? { ...current, recoveryCodes: codes.stored, updatedAt: now.toISOString() } : null
  );
  return saved ? codes.plain : null;
}

/* ---------- desafio do login ---------- */

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Cria o desafio depois da senha certa. Um desafio novo substitui os anteriores da mesma conta. */
export async function createChallenge(userId: string, now = new Date()) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  // O id é o próprio hash: a busca usa o índice por id.
  const challenge: TwoFactorChallenge = {
    id: tokenHash,
    userId,
    tokenHash,
    expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS).toISOString(),
    attempts: 0,
    createdAt: now.toISOString()
  };
  await mutateCollection<TwoFactorChallenge, undefined>(CHALLENGES, (items) => ({
    items: [...items.filter((item) => item.userId !== userId && new Date(item.expiresAt) > now), challenge],
    result: undefined
  }));
  return { token, expiresAt: challenge.expiresAt };
}

export type ChallengeResult =
  | { ok: true; userId: string; method: 'totp' | 'recovery'; recoveryRemaining: number }
  | { ok: false; status: number; message: string; restart?: boolean };

const expiredChallenge: ChallengeResult = {
  ok: false,
  status: 401,
  restart: true,
  message: 'A verificação expirou. Entre com a senha de novo.'
};

/** Troca o desafio + código por uma sessão. O desafio vale uma vez e no máximo 5 códigos errados. */
export async function redeemChallenge(token: string, code: string, now = new Date()): Promise<ChallengeResult> {
  if (!token) return expiredChallenge;
  const tokenHash = hashToken(token);
  const found = await findChallenge(tokenHash, now);
  if (!found) return expiredChallenge;

  const check = await verifySecondFactor(found.userId, code, now);
  if (check.ok) {
    // Uso único: só um pedido consegue retirar o desafio do banco.
    const consumed = await mutateCollection<TwoFactorChallenge, boolean>(CHALLENGES, (items) => {
      const next = items.filter((item) => item.tokenHash !== tokenHash);
      return next.length === items.length ? null : { items: next, result: true };
    });
    if (!consumed) return expiredChallenge;
    return { ok: true, userId: found.userId, method: check.method, recoveryRemaining: check.recoveryRemaining };
  }
  if (check.reason === 'not_enabled') {
    // A 2FA foi desligada no meio do caminho: recomeça pela senha, que agora basta.
    await mutateCollection<TwoFactorChallenge, boolean>(CHALLENGES, (items) => ({
      items: items.filter((item) => item.tokenHash !== tokenHash),
      result: true
    }));
    return expiredChallenge;
  }
  if (check.reason === 'blocked') {
    const minutes = Math.max(1, Math.ceil(check.retryAfterMs / 60_000));
    return {
      ok: false,
      status: 429,
      message: `Muitos códigos errados nesta conta. Aguarde ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} e tente de novo.`
    };
  }
  const attempts = await mutateCollection<TwoFactorChallenge, number>(CHALLENGES, (items) => {
    const index = items.findIndex((item) => item.tokenHash === tokenHash);
    if (index < 0) return null;
    const count = items[index].attempts + 1;
    if (count >= MAX_CHALLENGE_ATTEMPTS) return { items: items.filter((_, i) => i !== index), result: count };
    const next = [...items];
    next[index] = { ...items[index], attempts: count };
    return { items: next, result: count };
  });
  if (attempts === null || attempts >= MAX_CHALLENGE_ATTEMPTS)
    return { ok: false, status: 401, restart: true, message: 'Códigos errados demais. Entre com a senha de novo.' };
  return { ok: false, status: 400, message: 'Código incorreto. Confira o código que aparece agora no aplicativo.' };
}

async function findChallenge(tokenHash: string, now: Date) {
  const found = await findOne<TwoFactorChallenge>(CHALLENGES, tokenHash);
  return found && new Date(found.expiresAt) > now && found.attempts < MAX_CHALLENGE_ATTEMPTS ? found : undefined;
}
