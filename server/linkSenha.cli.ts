// Primeiro: as configurações do .env precisam existir antes dos outros módulos carregarem.
import './env';
import type { User } from '../src/types';
import { createPasswordReset, RESET_TTL_MS } from './auth/passwordReset';
import { closeDatabases, prepareDatabase, readCollection } from './database/repository';

/**
 * Link de redefinição de senha pelo terminal do servidor, para quando o envio de e-mail não está configurado e a
 * pessoa não lembra a senha (nem a provisória):
 *
 *   docker compose exec deliverydq node dist-server/link-senha.cjs email@exemplo.com
 *
 * O link vale 1 hora e uma vez só; quem abre define a senha nova na tela. Ninguém vê nem digita a senha por aqui.
 */
async function principal() {
  const email = (process.argv[2] ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Uso: node dist-server/link-senha.cjs email@exemplo.com');
    process.exit(1);
  }
  await prepareDatabase();
  const usuario = (await readCollection<User>('users')).find((item) => item.email?.toLowerCase() === email);
  if (!usuario) {
    await closeDatabases();
    console.error(`Nenhuma conta com o e-mail ${email}.`);
    process.exit(1);
  }
  const token = await createPasswordReset(usuario.id);
  await closeDatabases();
  const origem = (process.env.PUBLIC_APP_URL || 'http://localhost:3001').replace(/\/$/, '');
  console.log(`Link para ${email} (vale ${RESET_TTL_MS / 60_000} minutos, uma vez só):`);
  console.log(`${origem}/redefinir-senha/${token}`);
}

void principal();
