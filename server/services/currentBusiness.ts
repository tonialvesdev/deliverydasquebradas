import type { Business, User } from '../../src/types';
import { findOne } from '../database/repository';
import { activeBusinessId } from './lojaAtiva';

/**
 * Estabelecimento do usuário logado, ou null se o cadastro estiver incompleto.
 * Busca pelo índice do id: quase toda rota passa por aqui, e ler a lista inteira de
 * usuários e de lojas a cada requisição pesa mais a cada loja nova no servidor.
 */
export async function currentBusiness(userId: string) {
  const user = await findOne<User>('users', userId);
  if (!user?.businessId) return null;
  // A loja aberta neste aparelho (várias lojas na mesma conta) ou a principal.
  return (await findOne<Business>('businesses', activeBusinessId(user))) ?? null;
}
