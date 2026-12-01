// Primeiro: as configurações do .env precisam existir antes dos outros módulos carregarem.
import './env';
import { createApp, initializeApplication } from './app';
import { getSessionConfigWarning } from './auth/session';
import { closeDatabases, prepareDatabase } from './database/repository';
import { demoCredentials } from './services/demoAccount';
import { hideSignalSessionKeys } from './services/logSeguro';
import { alignStoreSlugs } from './routes/storefront';

// Antes de tudo: a biblioteca do WhatsApp Web escreveria as chaves das sessões no registro do servidor.
hideSignalSessionKeys();

const app = createApp();

const port = Number(process.env.PORT) || 3001;
const sessionWarning = getSessionConfigWarning();
if (sessionWarning) console.warn('[deliverydq]', sessionWarning);

async function start() {
  // Em produção, a pasta data/ do repositório não serve de banco: ela traz contas de exemplo
  // com senha conhecida, que virariam login válido no servidor público.
  if (
    process.env.NODE_ENV === 'production' &&
    !process.env.DELIVERYDQ_DATA_DIR?.trim() &&
    !process.env.DATABASE_URL?.trim()
  ) {
    console.error(
      '[deliverydq] defina DELIVERYDQ_DATA_DIR (uma pasta vazia fora do projeto) ou DATABASE_URL antes de iniciar em produção.'
    );
    process.exit(1);
  }

  // Com DATABASE_URL, conecta no Postgres e cria as tabelas antes de abrir a porta:
  // sem banco, o servidor para aqui com a explicação, em vez de subir e falhar a cada requisição.
  try {
    console.log(`[deliverydq] banco de dados: ${await prepareDatabase()}`);
  } catch (error) {
    console.error(`[deliverydq] ${(error as Error).message}`);
    process.exit(1);
  }

  // Lojas que mudaram de nome antes de o endereço do cardápio acompanhar o nome.
  void alignStoreSlugs()
    .then((count) => count && console.log(`[deliverydq] endereço do cardápio atualizado em ${count} loja(s)`))
    .catch((error) => console.warn('[deliverydq] endereços do cardápio:', (error as Error).message));

  const server = app.listen(port, () => {
    console.log(`Delivery das Quebradas API on port ${port}`);
    const credentials = demoCredentials();
    if (credentials) console.log(`[deliverydq] acesso de demonstração: ${credentials.email} / ${credentials.password}`);
  });

  // Encerramento limpo (systemd, pm2, Docker, Ctrl+C): para de aceitar conexões e fecha o banco.
  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[deliverydq] ${signal} recebido, encerrando…`);
    const finish = () =>
      closeDatabases()
        .catch(() => undefined)
        .finally(() => process.exit(0));
    // Conexões que não terminam (ex.: eventos ao vivo abertos) não seguram o processo para sempre.
    setTimeout(finish, 5_000).unref();
    server.close(finish);
    server.closeIdleConnections?.();
  };
  process.once('SIGTERM', () => stop('SIGTERM'));
  process.once('SIGINT', () => stop('SIGINT'));

  // Conta de demonstração e cópia de segurança diária rodam em segundo plano: o servidor
  // já aceita requisições enquanto isso, sem atrasar a subida.
  initializeApplication().catch((error) =>
    console.warn('[deliverydq] não foi possível preparar o ambiente:', (error as Error).message)
  );
}

void start();
