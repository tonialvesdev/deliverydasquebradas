import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { User } from '../../src/types';
import { mutateCollection } from '../database/repository';
import { emailConfigured, emailConfirmationEmail, sendEmail } from '../services/email';
import { publicOrigin } from './passwordReset';

/**
 * Confirmação do e-mail de quem cria uma conta. A pessoa já pode explorar o painel, mas o cardápio só é publicado e
 * os pedidos só chegam depois de clicar no link. Só vale com o envio de e-mail configurado: sem ele ninguém
 * conseguiria confirmar, então nada fica travado. Só o hash do código é guardado.
 */
interface EmailConfirmation {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
}

const COLLECTION = 'email-confirmations';
export const CONFIRMATION_TTL_MS = 7 * 24 * 3_600_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** A conta ainda precisa confirmar o e-mail? */
export const emailPending = (user: Pick<User, 'emailPendingSince'> | undefined) =>
  Boolean(user?.emailPendingSince && emailConfigured());

export async function createEmailConfirmation(userId: string, now = new Date()) {
  const token = randomBytes(32).toString('base64url');
  const confirmation: EmailConfirmation = {
    id: randomUUID(),
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + CONFIRMATION_TTL_MS).toISOString()
  };
  await mutateCollection<EmailConfirmation, undefined>(COLLECTION, (items) => ({
    // Um link novo invalida os anteriores da mesma conta; os vencidos de todos saem junto.
    items: [...items.filter((item) => item.userId !== userId && new Date(item.expiresAt) > now), confirmation],
    result: undefined
  }));
  return token;
}

/** Tira a pendência da conta. Devolve a conta, ou null se ela não existe mais. */
export function clearEmailPending(userId: string) {
  return mutateCollection<User, User>('users', (users) => {
    const index = users.findIndex((item) => item.id === userId);
    if (index < 0) return null;
    const next = [...users];
    next[index] = { ...users[index], emailPendingSince: undefined };
    return { items: next, result: next[index] };
  });
}

/** Confirma o e-mail pelo código do link, que vale uma vez só. Devolve a conta, ou null se o link não vale. */
export async function redeemEmailConfirmation(token: string, now = new Date()) {
  const tokenHash = hashToken(token);
  const found = await mutateCollection<EmailConfirmation, EmailConfirmation | null>(COLLECTION, (items) => {
    const match = items.find((item) => item.tokenHash === tokenHash && new Date(item.expiresAt) > now);
    return { items: items.filter((item) => item !== match && new Date(item.expiresAt) > now), result: match ?? null };
  });
  return found ? clearEmailPending(found.userId) : null;
}

/** Cria o link e envia o e-mail. Lança erro se o envio falhar: quem chama decide o que dizer. */
export async function sendConfirmationEmail(req: Request, user: Pick<User, 'id' | 'name' | 'email'>) {
  const token = await createEmailConfirmation(user.id);
  await sendEmail({
    to: user.email,
    ...emailConfirmationEmail(user.name, `${publicOrigin(req)}/confirmar-email/${token}`)
  });
}
