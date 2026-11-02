// Sobe o build de produção (dist-server/index.cjs) para os testes de navegador, sempre
// com uma pasta de dados temporária e vazia: cada execução começa do zero e nada toca
// nos dados reais. Quem chama (o webServer do Playwright) encerra este processo no fim.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const porta = process.env.E2E_PORT || '3607';

if (!existsSync(path.join(raiz, 'dist-server', 'index.cjs')) || !existsSync(path.join(raiz, 'dist', 'index.html'))) {
  console.error(
    'Faltam os builds: rode "npm run build" e "npm run build:server" (o script "npm run test:e2e" já faz isso).'
  );
  process.exit(1);
}

// Pasta curta no TEMP: o armazenamento do navegador/servidor estoura o limite de caminho do Windows em pastas fundas.
const pasta = mkdtempSync(path.join(os.tmpdir(), 'mp-e2e-'));

const servidor = spawn(process.execPath, ['dist-server/index.cjs'], {
  cwd: raiz, // o servidor lê data/demo-account.json a partir daqui
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: porta,
    NODE_ENV: 'production',
    HABILITAR_DEMO: '1',
    ADMIN_EMAILS: 'demo@maispedido.ai',
    SESSION_SECRET: 'segredo-de-teste-e2e-0123456789abcdef',
    MAISPEDIDO_DATA_DIR: path.join(pasta, 'data'),
    MAISPEDIDO_WEB_DIR: path.join(raiz, 'dist'),
    // Arquivos que não existem: o teste não pode herdar chaves nem o segredo de sessão da máquina.
    MAISPEDIDO_ENV_FILE: path.join(pasta, 'nao-existe.env'),
    MAISPEDIDO_SESSION_SECRET_FILE: path.join(pasta, 'segredo-de-sessao')
  }
});

let encerrando = false;
function encerrar(codigo = 0) {
  if (encerrando) return;
  encerrando = true;
  try {
    servidor.kill();
  } catch {
    /* já encerrou */
  }
  setTimeout(() => {
    try {
      rmSync(pasta, { recursive: true, force: true });
    } catch {
      /* o Windows pode segurar o arquivo por um instante */
    }
    process.exit(codigo);
  }, 300);
}

servidor.on('exit', (codigo) => encerrar(codigo ?? 0));
for (const sinal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sinal, () => encerrar(0));
process.on('exit', () => {
  try {
    servidor.kill();
  } catch {
    /* já encerrou */
  }
});
