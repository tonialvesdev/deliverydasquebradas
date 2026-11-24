import { AsyncLocalStorage } from 'node:async_hooks';
import type { Business, User } from '../../src/types';

/**
 * Várias lojas na mesma conta: o dono escolhe em cada aparelho qual loja está aberta (cabeçalho x-store-id).
 * A escolha vale só para as requisições daquele aparelho: o computador da loja A continua imprimindo as
 * comandas da loja A mesmo que o dono abra a loja B no celular. Sem cabeçalho, vale a loja principal da conta.
 *
 * O requireAuth confere que a loja pedida é do próprio usuário (dono) antes de guardar aqui.
 */

type ActiveStore = { userId: string; businessId: string };
const storage = new AsyncLocalStorage<ActiveStore>();

export const runWithActiveStore = <T>(active: ActiveStore, run: () => T) => storage.run(active, run);

/** Loja aberta neste aparelho para este usuário (ou a principal da conta). */
export function activeBusinessId(user: Pick<User, 'id' | 'businessId'>) {
  const active = storage.getStore();
  return active && active.userId === user.id ? active.businessId : user.businessId;
}

/** Só o dono troca de loja, e só para uma loja dele. */
export const canOpenStore = (user: Pick<User, 'id' | 'teamRole'>, business: Pick<Business, 'userId'> | undefined) =>
  Boolean(business && business.userId === user.id && !user.teamRole);

/** Quantas lojas a conta pode ter (liberado pelo administrador; padrão 1). */
export const storeLimitOf = (user: Pick<User, 'storeLimit'>) =>
  Math.max(1, Math.min(20, Math.floor(user.storeLimit ?? 1)));
