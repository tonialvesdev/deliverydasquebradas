import type { Business, User } from '../../src/types';
import { findOne } from '../database/repository';

/**
 * Estabelecimento do usuário logado, ou null se o cadastro estiver incompleto.
 * Busca pelo índice do id: quase toda rota passa por aqui, e ler a lista inteira de
 * usuários e de lojas a cada requisição pesa mais a cada loja nova no servidor.
 */
export async function currentBusiness(userId: string) {
  const user = await findOne<User>('users', userId);
  if (!user?.businessId) return null;
  return (await findOne<Business>('businesses', user.businessId)) ?? null;
}
