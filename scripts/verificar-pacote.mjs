import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Confere o app empacotado antes de ele ir para as lojas: nenhum segredo, banco de dados ou dado pessoal
 * pode estar dentro do app.asar. Roda sozinho no fim do `npm run desktop:package` (no computador e no CI)
 * e falha o empacotamento se achar algo. Nunca imprime o valor de um segredo, só o nome.
 *
 * Uso direto: node scripts/verificar-pacote.mjs <pasta de saída do electron-builder>
 */

const require = createRequire(import.meta.url);

/** Variáveis que viram segredo se vazarem. ERROR_REPORT_KEY vai no app de propósito (só permite enviar erros). */
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASS\b|KEY|DATABASE_URL|CSC_|ADMIN_EMAILS|SSH/i;
const EXPECTED_INSIDE = new Set(['ERROR_REPORT_KEY']);
const BORING = /^(true|false|production|development|sandbox|producao|https?:\/\/localhost.*)$/i;

/** Chaves com formato conhecido (servem mesmo que o valor não esteja nas variáveis deste build). */
const PATTERNS = {
  'chave da Anthropic': /sk-ant-[A-Za-z0-9_-]{20,}/,
  'chave da OpenAI': /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/,
  'token do Mercado Pago': /\bAPP_USR-\d{6,}-\d{6}-[a-f0-9]{20,}/,
  'chave do Resend': /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}/,
  'chave privada (PEM)': /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  'token do GitHub': /\bgh[pousr]_[A-Za-z0-9]{36,}/,
  'token da Meta': /\bEAA[A-Za-z0-9]{60,}/
};

/** Arquivos que nunca podem ir: banco, cópias, ambiente, segredo de sessão, conta de demonstração. */
const FORBIDDEN_FILE =
  /(\.db|\.db-wal|\.db-shm|\.sqlite|\.env(\..+)?|session-secret|\.pfx|\.p12|\.pem|demo-account\.json)$|(^|\/)backups\//i;

function secretValues() {
  const values = new Map();
  const add = (name, raw) => {
    const value = String(raw ?? '')
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (name.startsWith('VITE_') || EXPECTED_INSIDE.has(name) || value.length < 8 || BORING.test(value)) return;
    if (name === 'ADMIN_EMAILS')
      value.split(',').forEach((email, i) => email.trim().length >= 6 && values.set(`${name}[${i}]`, email.trim()));
    else values.set(name, value);
  };
  for (const [name, value] of Object.entries(process.env)) if (SECRET_NAME.test(name)) add(name, value);
  for (const file of ['.env', '.env.local', '.env.production']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (match && SECRET_NAME.test(match[1])) add(`${file}:${match[1]}`, match[2]);
    }
  }
  if (existsSync('.session-secret')) add('.session-secret', readFileSync('.session-secret', 'utf8'));
  return values;
}

function filesUnder(root) {
  const list = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else list.push(full);
    }
  })(root);
  return list;
}

export function verifyPackage(outputDir) {
  const archive = path.join(outputDir, 'win-unpacked', 'resources', 'app.asar');
  if (!existsSync(archive)) throw new Error(`Não achei o app empacotado em ${archive}.`);
  const extracted = mkdtempSync(path.join(tmpdir(), 'mp-verificar-'));
  try {
    require('@electron/asar').extractAll(archive, extracted);
    const files = filesUnder(extracted);
    const problems = [];
    const relative = (file) => path.relative(extracted, file).replace(/\\/g, '/');
    for (const file of files)
      if (FORBIDDEN_FILE.test(relative(file))) problems.push(`arquivo proibido no pacote: ${relative(file)}`);
    const secrets = secretValues();
    for (const file of files) {
      if (statSync(file).size > 40 * 1024 * 1024) continue;
      const text = readFileSync(file).toString('latin1');
      for (const [name, value] of secrets) if (text.includes(value)) problems.push(`${name} está em ${relative(file)}`);
      for (const [name, pattern] of Object.entries(PATTERNS))
        if (pattern.test(text)) problems.push(`${name} em ${relative(file)}`);
    }
    // O launcher da Central não tem o config.json do app da loja (tem o central.json).
    const arquivoConfig = path.join(extracted, 'desktop', 'config.json');
    const config = existsSync(arquivoConfig) ? JSON.parse(readFileSync(arquivoConfig, 'utf8')) : {};
    return { files: files.length, secretsChecked: secrets.size, problems: [...new Set(problems)], config };
  } finally {
    rmSync(extracted, { recursive: true, force: true });
  }
}

if (
  path.resolve(process.argv[1] ?? '') ===
  path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
) {
  const outputDir = process.argv[2];
  if (!outputDir) {
    console.error('Uso: node scripts/verificar-pacote.mjs <pasta de saída do electron-builder>');
    process.exit(2);
  }
  const result = verifyPackage(outputDir);
  console.log(`Verificados ${result.files} arquivos e ${result.secretsChecked} segredos deste build.`);
  if (result.problems.length) {
    console.error('\nO pacote tem dados que não podem ir para as lojas:\n- ' + result.problems.join('\n- '));
    process.exit(1);
  }
  console.log('Pacote limpo: nenhum segredo, banco de dados ou dado pessoal.');
}
