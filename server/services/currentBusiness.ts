import type { Business, User } from '../../src/types';
import { readCollection } from '../database/repository';

/** Estabelecimento do usuário logado, ou null se o cadastro estiver incompleto. */
export async function currentBusiness(userId: string) {
  const user = (await readCollection<User>('users')).find((item) => item.id === userId);
  if (!user) return null;
  return (await readCollection<Business>('businesses')).find((item) => item.id === user.businessId) ?? null;
}
