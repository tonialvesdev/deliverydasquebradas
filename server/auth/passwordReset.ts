import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { User } from '../../src/types';
import { MIN_PASSWORD_LENGTH } from '../../src/config/conta';
import { mutateCollection } from '../database/repository';
import { hashPassword } from './password';

/** Pedido de redefinição de senha. Só o hash do código é guardado: quem lê o banco não consegue usar o link. */
export interface PasswordReset {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

export const RESET_TTL_MS = 60 * 60 * 1000;
export { MIN_PASSWORD_LENGTH };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Cria um código de uso único (vale 1 hora, ou o prazo informado) e devolve o código em texto, para o link. */
export async function createPasswordReset(userId: string, now = new Date(), ttlMs = RESET_TTL_MS) {
  const token = randomBytes(32).toString('base64url');
  const reset: PasswordReset = {
    id: randomUUID(),
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
    createdAt: now.toISOString()
  };
  await mutateCollection<PasswordReset, undefined>('password-resets', (items) => ({
    // Um código novo invalida os anteriores do mesmo usuário; os vencidos de todos saem junto.
    items: [...items.filter((item) => item.userId !== userId && new Date(item.expiresAt) > now), reset],
    result: undefined
  }));
  return token;
}

/**
 * Troca a senha usando o código do link. O código vale uma vez só: sai do banco na
 * mesma transação. Devolve o usuário, ou um erro para mostrar.
 */
export async function redeemPasswordReset(
  token: string,
  newPassword: string,
  now = new Date()
): Promise<{ user: User } | { error: string }> {
  if (newPassword.length < MIN_PASSWORD_LENGTH)
    return { error: `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.` };
  const tokenHash = hashToken(token);
  const reset = await mutateCollection<PasswordReset, PasswordReset | 'invalid'>('password-resets', (items) => {
    const found = items.find((item) => item.tokenHash === tokenHash);
    if (!found || new Date(found.expiresAt) <= now)
      return { items: items.filter((item) => new Date(item.expiresAt) > now), result: 'invalid' };
    return { items: items.filter((item) => item.userId !== found.userId), result: found };
  });
  if (!reset || reset === 'invalid')
    return { error: 'Este link de redefinição é inválido ou já venceu. Peça um link novo.' };
  const user = await setPassword(reset.userId, newPassword, now, { emailProven: true });
  return user ? { user } : { error: 'Conta não encontrada.' };
}

/** Grava a senha nova e marca o momento, para derrubar as sessões abertas antes dele. */
export async function setPassword(userId: string, newPassword: string, now = new Date(), { emailProven = false } = {}) {
  return mutateCollection<User, User>('users', (users) => {
    const index = users.findIndex((item) => item.id === userId);
    if (index < 0) return null;
    const user: User = { ...users[index], password: hashPassword(newPassword), passwordChangedAt: now.toISOString() };
    // A senha escolhida pelo próprio cliente substitui a provisória que o consultor gerou.
    delete user.senhaProvisoria;
    if (emailProven) user.emailPendingSince = undefined;
    const next = [...users];
    next[index] = user;
    return { items: next, result: user };
  });
}

/** Endereço público do sistema para montar o link (PUBLIC_APP_URL ou o endereço desta requisição). */
export function publicOrigin(req: Request) {
  const configured = process.env.PUBLIC_APP_URL?.trim() || process.env.VITE_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  const origin = req.header('origin');
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  return `${req.protocol}://${req.get('host')}`;
}

export const resetLink = (req: Request, token: string) => `${publicOrigin(req)}/redefinir-senha/${token}`;
