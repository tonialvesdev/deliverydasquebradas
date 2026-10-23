// Primeiro: as configurações do .env precisam existir antes dos outros módulos carregarem.
import './env';
import { createApp, initializeApplication } from './app';
import { getSessionConfigWarning } from './auth/session';
import { demoCredentials } from './services/demoAccount';

const app = createApp();

const port = Number(process.env.PORT) || 3001;
const sessionWarning = getSessionConfigWarning();
if (sessionWarning) console.warn('[maispedido]', sessionWarning);

app.listen(port, () => {
  console.log(`MaisPedido API on port ${port}`);
  const credentials = demoCredentials();
  if (credentials) console.log(`[maispedido] acesso de demonstração: ${credentials.email} / ${credentials.password}`);
});

// Conta de demonstração e cópia de segurança diária rodam em segundo plano: o servidor
// já aceita requisições enquanto isso, sem atrasar a subida.
initializeApplication().catch((error) => console.warn('[maispedido] não foi possível preparar o ambiente:', (error as Error).message));
