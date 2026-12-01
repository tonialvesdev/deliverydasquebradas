// Primeiro: as configurações do .env precisam existir antes dos outros módulos carregarem.
import './env';
import { closeDatabases, prepareDatabase } from './database/repository';
import { criarConta, gerarSenhaProvisoria } from './services/novaConta';

/**
 * Cria uma conta pelo terminal do servidor. Serve para a primeira conta (a do administrador),
 * já que com o cadastro fechado ninguém consegue se cadastrar pela tela:
 *
 *   docker compose exec deliverydq node dist-server/criar-conta.cjs email@exemplo.com "Nome" "Estabelecimento"
 *
 * Mostra a senha gerada uma única vez. Depois, coloque o e-mail em ADMIN_EMAILS e reinicie para
 * a conta virar administradora. As contas dos clientes são criadas pelo painel /admin.
 */
async function principal() {
  const [email = '', nome = '', loja = ''] = process.argv.slice(2).map((valor) => valor.trim());
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !nome || !loja) {
    console.error('Uso: node dist-server/criar-conta.cjs email@exemplo.com "Nome" "Estabelecimento"');
    process.exit(1);
  }
  await prepareDatabase();
  const senha = gerarSenhaProvisoria();
  const criada = await criarConta({
    name: nome,
    email: email.toLowerCase(),
    password: senha,
    businessName: loja,
    senhaProvisoria: true
  });
  await closeDatabases();
  if (!criada) {
    console.error(`Já existe uma conta com o e-mail ${email}.`);
    process.exit(1);
  }
  console.log(`Conta criada: ${criada.user.email}`);
  console.log(`Senha provisória (anote agora, ela não aparece de novo): ${senha}`);
}

void principal();
