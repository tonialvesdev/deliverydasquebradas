#!/usr/bin/env node
/**
 * Launcher de apresentação do Delivery das Quebradas.
 *
 * Sobe a API e a interface, espera as duas responderem, mostra as credenciais de
 * demonstração e abre o navegador já na tela de login. Encerrar com Ctrl+C.
 *
 * Uso:
 *   node launcher/painel.mjs                (abre o navegador)
 *   node launcher/painel.mjs --sem-navegador
 *   node launcher/painel.mjs --producao     (build + start, para apresentação final)
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argumentos = new Set(process.argv.slice(2));
const abrirNavegador = !argumentos.has('--sem-navegador');
const modoProducao = argumentos.has('--producao');

const API = 'http://localhost:3001';
const PORTA_CLIENTE_PADRAO = 5173;

const cores = {
  verde: (texto) => `\u001b[32m${texto}\u001b[0m`,
  amarelo: (texto) => `\u001b[33m${texto}\u001b[0m`,
  vermelho: (texto) => `\u001b[31m${texto}\u001b[0m`,
  cinza: (texto) => `\u001b[90m${texto}\u001b[0m`,
  negrito: (texto) => `\u001b[1m${texto}\u001b[0m`
};

function banner(credenciais, urlFinal) {
  const linha = '─'.repeat(62);
  console.log('');
  console.log(cores.verde(linha));
  console.log(`  ${cores.negrito('Delivery das Quebradas')} ${cores.cinza('· ambiente de apresentação')}`);
  console.log(cores.verde(linha));
  console.log(`  Sistema:     ${cores.negrito(urlFinal)}`);
  console.log(`  API:         ${API}`);
  if (credenciais) {
    console.log('');
    console.log(`  ${cores.amarelo('Login de demonstração')}`);
    console.log(`  Email:       ${cores.negrito(credenciais.email)}`);
    console.log(`  Senha:       ${cores.negrito(credenciais.password)}`);
  } else {
    console.log('');
    console.log(cores.cinza('  Conta de demonstração não configurada (data/demo-account.json ausente).'));
  }
  console.log('');
  console.log(cores.cinza('  Encerrar: Ctrl+C'));
  console.log(cores.verde(linha));
  console.log('');
}

function credenciaisDoSeed() {
  try {
    const arquivo = path.join(raiz, 'data', 'demo-account.json');
    if (!existsSync(arquivo)) return null;
    const seed = JSON.parse(readFileSync(arquivo, 'utf8'));
    return { email: process.env.DEMO_EMAIL || seed.email, password: seed.password };
  } catch {
    return null;
  }
}

function portaEmUso(porta) {
  return new Promise((resolve) => {
    const socket = createConnection({ port: porta, host: '127.0.0.1' });
    socket.setTimeout(700);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => resolve(false));
  });
}

async function esperarHttp(url, tentativas, intervalo) {
  for (let i = 0; i < tentativas; i += 1) {
    try {
      const resposta = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (resposta.status < 500) return true;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, intervalo));
  }
  return false;
}

function abrirNoNavegador(url) {
  const comando =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    spawn(comando[0], comando[1], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    console.log(cores.cinza(`  Não consegui abrir o navegador. Acesse manualmente: ${url}`));
  }
}

async function principal() {
  console.log(cores.cinza('\n  preparando o ambiente de apresentação...'));

  if (!existsSync(path.join(raiz, 'node_modules'))) {
    console.error(cores.vermelho('\n  node_modules não encontrado. Rode "npm install" nesta pasta e tente de novo.\n'));
    process.exit(1);
  }

  if (await portaEmUso(3001)) {
    console.error(cores.vermelho('\n  A porta 3001 já está em uso. Feche o outro processo e tente de novo.\n'));
    process.exit(1);
  }

  // Expõe as credenciais de demonstração na tela de login e garante a conta.
  const ambiente = {
    ...process.env,
    MOSTRAR_CREDENCIAIS_DEMO: '1',
    // Cópias de segurança pelo próprio computador (server/routes/backup.ts).
    DELIVERYDQ_COMPUTADOR_LOCAL: '1',
    FORCE_COLOR: '1'
  };

  // Subimos os dois serviços com o próprio Node, apontando para os CLIs dentro de
  // node_modules. Isso evita scripts .cmd e processos intermediários do npm.
  const tsx = path.join(raiz, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const vite = path.join(raiz, 'node_modules', 'vite', 'bin', 'vite.js');

  for (const arquivo of [tsx, vite]) {
    if (!existsSync(arquivo)) {
      console.error(cores.vermelho(`\n  Dependência ausente: ${arquivo}\n  Rode "npm install" e tente de novo.\n`));
      process.exit(1);
    }
  }

  const servicos = [
    { rotulo: 'api', cor: cores.amarelo, args: [tsx, 'watch', 'server/index.ts'] },
    { rotulo: 'web', cor: cores.verde, args: [vite] }
  ];
  if (modoProducao) servicos.pop(); // em produção só a API serve o sistema

  console.log(cores.cinza(`  iniciando: ${servicos.map((s) => s.rotulo).join(' + ')}\n`));

  const filhos = servicos.map((servico) => {
    const filho = spawn(process.execPath, servico.args, {
      cwd: raiz,
      env: ambiente,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    const escrever = (fluxo) => {
      fluxo.setEncoding('utf8');
      fluxo.on('data', (pedaco) => {
        for (const linha of String(pedaco).split(/\r?\n/)) {
          if (linha.trim()) console.log(`${servico.cor(`[${servico.rotulo}]`)} ${linha}`);
        }
      });
    };
    escrever(filho.stdout);
    escrever(filho.stderr);
    return { ...servico, filho };
  });

  // A porta da interface pode mudar se a padrão estiver ocupada: lemos do log.
  let portaCliente = PORTA_CLIENTE_PADRAO;
  const web = filhos.find((f) => f.rotulo === 'web');
  if (web) {
    web.filho.stdout.on('data', (pedaco) => {
      const encontrada = /localhost:(\d{4,5})/.exec(String(pedaco));
      if (encontrada) portaCliente = Number(encontrada[1]);
    });
  }

  const encerrar = () => {
    console.log(cores.cinza('\n  encerrando...'));
    for (const { filho } of filhos) {
      if (filho.killed || filho.exitCode !== null) continue;
      if (process.platform === 'win32' && filho.pid) {
        spawn('taskkill', ['/pid', String(filho.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
      } else {
        filho.kill('SIGTERM');
      }
    }
    setTimeout(() => process.exit(0), 700);
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
  for (const { filho, rotulo } of filhos) {
    filho.on('exit', (codigo) => {
      if (codigo === 0 || codigo === null) return;
      console.log(cores.cinza(`\n  [${rotulo}] encerrado com código ${codigo}.`));
    });
  }

  const apiPronta = await esperarHttp(`${API}/api/demo`, 60, 500);
  const clientePronto = await esperarHttp(`http://localhost:${portaCliente}`, 60, 500);

  if (!apiPronta || !clientePronto) {
    console.error(cores.vermelho('\n  O sistema não respondeu a tempo. Verifique as mensagens acima.\n'));
    encerrar();
    return;
  }

  const urlFinal = `http://localhost:${portaCliente}/login`;
  banner(credenciaisDoSeed(), urlFinal);
  if (abrirNavegador) abrirNoNavegador(urlFinal);
}

principal().catch((erro) => {
  console.error(cores.vermelho(`\n  Falha ao iniciar: ${erro.message}\n`));
  process.exit(1);
});
