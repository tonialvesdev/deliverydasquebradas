import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Gera o instalador que vai para os clientes: npm run desktop:clientes -- https://app.seudominio.com.br
 * (ou com a variável DELIVERYDQ_CLOUD_URL, como no GitHub Actions).
 *
 * Sem endereço válido, o app instalado cairia em silêncio no modo "só neste computador", com um banco em cada
 * máquina. Por isso este comando se recusa a gerar nesse caso, e confere se o servidor responde antes do build.
 * Para o seu próprio computador, use npm run desktop:package.
 */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const EXEMPLO = /(^|[.-])(seudominio|seu_dominio|exemplo|example|servidor-do-deliverydq)([.-]|$)/;

/** Mesma regra do app (serverOrigin em desktop/main.cjs), sem as redes internas: um cliente não as alcança. */
export function validarEndereco(valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return { erro: 'Falta o endereço do servidor.' };
  let url;
  try {
    url = new URL(texto);
  } catch {
    return { erro: `"${texto}" não é um endereço. Use o formato https://app.seudominio.com.br` };
  }
  const local = LOCAL.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    return { erro: `O endereço precisa começar com https:// (recebi ${url.protocol}//).` };
  }
  if (EXEMPLO.test(url.hostname)) return { erro: `"${url.hostname}" é um endereço de exemplo. Use o do seu servidor.` };
  if (!local && !url.hostname.includes('.')) return { erro: `"${url.hostname}" não é um domínio público.` };
  return { origem: url.origin, local };
}

/** O endereço precisa ser mesmo um servidor Delivery das Quebradas no ar: /api/health se identifica. */
export async function conferirServidor(origem, buscar = fetch) {
  let resposta;
  try {
    resposta = await buscar(`${origem}/api/health`, { signal: AbortSignal.timeout(15_000) });
  } catch {
    return `Não consegui acessar ${origem}. O servidor está no ar e o endereço está certo?`;
  }
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok || corpo?.app !== 'deliverydq') {
    return `${origem} respondeu, mas não é um servidor do Delivery das Quebradas (confira o endereço).`;
  }
  return '';
}

async function principal() {
  const parar = (mensagem) => {
    console.error(`\nInstalador NÃO gerado. ${mensagem}\n`);
    process.exit(1);
  };
  const { origem, local, erro } = validarEndereco(process.argv[2] ?? process.env.DELIVERYDQ_CLOUD_URL);
  if (erro) parar(erro);
  const falha = await conferirServidor(origem);
  if (falha) parar(falha);
  console.log(`Servidor conferido: ${origem}`);
  if (local) console.warn('[aviso] Endereço deste computador: serve só para teste. Não distribua este instalador.');
  if (!process.env.ERROR_REPORT_KEY?.trim()) {
    console.warn('[aviso] Sem ERROR_REPORT_KEY: os erros dos computadores dos clientes não chegam ao servidor.');
  }

  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  try {
    execFileSync(process.execPath, [path.join('scripts', 'package-desktop.mjs')], {
      cwd: raiz,
      stdio: 'inherit',
      env: { ...process.env, DELIVERYDQ_CLOUD_URL: origem }
    });
  } finally {
    // O desktop/config.json do build não pode ficar valendo aqui: travaria o app de desenvolvimento neste servidor.
    writeFileSync(
      path.join(raiz, 'desktop', 'config.json'),
      `${JSON.stringify({ cloudUrl: '', updateUrl: '', errorReportKey: '' }, null, 2)}\n`
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
