import { createApp } from './app';
import { getSessionConfigWarning } from './auth/session';
import { demoCredentials, ensureDemoAccount } from './services/demoAccount';

const app = createApp();

const port = Number(process.env.PORT) || 3001;
const sessionWarning = getSessionConfigWarning();
if (sessionWarning) console.warn('[maispedido]', sessionWarning);

app.listen(port, () => {
  console.log(`MaisPedido API on port ${port}`);
  const credentials = demoCredentials();
  if (credentials) console.log(`[maispedido] acesso de demonstração: ${credentials.email} / ${credentials.password}`);
});

// A conta de demonstração é garantida em segundo plano: o servidor já aceita
// requisições enquanto isso, sem atrasar a subida.
ensureDemoAccount().catch((error) => console.warn('[maispedido] não foi possível preparar a conta de demonstração:', (error as Error).message));
