/**
 * Gera src/styles/publico.generated.css: a parte do CSS do sistema (src/styles/index.css) que as páginas
 * públicas usam: cardápio digital, acompanhamento do pedido, link do entregador, landing e termos.
 *
 * Por quê: o index.css tem perto de 720 KB (112 KB comprimido) com todas as telas do painel, e era baixado antes
 * da primeira tela em qualquer página. Quem abre o cardápio no 4G esperava por estilos que nunca ia usar. Agora o
 * main.tsx carrega só este arquivo, e as telas do sistema (painel, login, planos, admin...) importam o index.css
 * completo.
 *
 * Como decide: junta as palavras do código das páginas públicas e de tudo o que elas importam (mais o
 * index.html). Uma regra fica quando pelo menos um seletor dela só exige classes que aparecem nesse código (ou
 * que começam com um pedaço montado nele, como `is-${estado}`). Seletores sem classe (body, button, :root)
 * ficam sempre, e as classes que o Leaflet põe no mapa também. Uma classe que não aparece em nenhum lugar do
 * código não é usada pelas páginas públicas: ou é de uma tela antiga, ou do sistema montada em tempo de execução.
 *
 * A ordem das regras é a do index.css. Nas telas do sistema este arquivo vem primeiro e o index.css completo
 * depois, repetindo as mesmas regras nas posições originais: a cascata do painel fica idêntica à de antes.
 *
 * Rode `npm run theme:dark` depois de editar qualquer CSS de src/ (ele gera o tema noturno e este arquivo).
 * O `npm run build` já regenera os dois.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import postcss from 'postcss';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src');
const STYLES = path.join(SRC, 'styles');
const OUTPUT_NAME = 'publico.generated.css';
const OUTPUT = path.join(STYLES, OUTPUT_NAME);

/** Páginas abertas por quem não usa o sistema: clientes das lojas, entregadores e visitantes da landing. */
export const PUBLIC_PAGES = ['Landing', 'Storefront', 'CourierPage', 'Legal', 'Marketplace'];
/** Classes que bibliotecas põem nas páginas públicas (o mapa do entregador e do acompanhamento). */
const LIBRARY_PREFIXES = ['leaflet-'];

/* ---------- palavras do código ---------- */

const TOKEN = /[A-Za-z_-][\w-]*/g;
const tokensOf = (text) => text.match(TOKEN) ?? [];
/** Começo de classe montada no código: `is-${estado}` ou 'crm-' + nome. */
const PREFIX = /([A-Za-z_][\w-]*[-_])\$\{|(['"`])([A-Za-z_][\w-]*[-_])\2\s*\+/g;
const prefixesOf = (text) => [...text.matchAll(PREFIX)].map((match) => match[1] ?? match[3]);

/** Arquivos que o main.tsx alcança sem passar pelas telas do sistema (as páginas públicas entram inteiras). */
async function publicSourceFiles() {
  const result = await build({
    entryPoints: [path.join(SRC, 'main.tsx')],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    packages: 'external',
    logLevel: 'silent',
    jsx: 'automatic',
    loader: Object.fromEntries(
      [
        '.css',
        '.svg',
        '.png',
        '.jpg',
        '.jpeg',
        '.webp',
        '.gif',
        '.woff',
        '.woff2',
        '.mp4',
        '.webm',
        '.mp3',
        '.wav'
      ].map((ext) => [ext, 'empty'])
    ),
    plugins: [
      {
        name: 'so-paginas-publicas',
        setup(builder) {
          // Telas do sistema carregadas pelo roteador ficam de fora; as públicas entram com tudo o que importam.
          builder.onResolve({ filter: /^\.\.\/pages\// }, (args) =>
            args.kind === 'dynamic-import' && !PUBLIC_PAGES.includes(path.basename(args.path))
              ? { path: args.path, external: true }
              : undefined
          );
          // Importações especiais do Vite (?url, ?raw, virtual:) não têm classes.
          builder.onResolve({ filter: /\?|^virtual:/ }, (args) => ({ path: args.path, external: true }));
        }
      }
    ]
  });
  return Object.keys(result.metafile.inputs)
    .map((file) => path.resolve(root, file))
    .filter((file) => file.startsWith(SRC) && /\.(tsx?|jsx?)$/.test(file));
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(tsx?|jsx?)$/.test(entry.name) && !/\.(test|spec)\.[jt]sx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

function vocabulary(files, extra = '') {
  const words = new Set(tokensOf(extra));
  const prefixes = new Set();
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const word of tokensOf(text)) words.add(word);
    // Pedaços de classe montados no código valem para todas as classes que começam com eles.
    for (const prefix of prefixesOf(text)) if (prefix.length >= 3) prefixes.add(prefix);
  }
  return { words, prefixes: [...prefixes] };
}

const knows = ({ words, prefixes }, name) => words.has(name) || prefixes.some((prefix) => name.startsWith(prefix));

/* ---------- seletores ---------- */

/** Classes que o seletor exige (fora de :not(), :is(), :has()... e de atributos, que não decidem aqui). */
function requiredClasses(selector) {
  let text = selector.replace(/\[[^\]]*\]/g, '');
  while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, '');
  return [...text.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((match) => match[1]);
}

/* ---------- geração ---------- */

const KEPT_AT_RULES = new Set([
  'font-face',
  'keyframes',
  '-webkit-keyframes',
  'property',
  'charset',
  'page',
  'counter-style'
]);
const NESTING_AT_RULES = new Set(['media', 'supports', 'container', 'layer']);

async function vocabularies() {
  const publicFiles = await publicSourceFiles();
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const publicWords = vocabulary(publicFiles, html);
  const allWords = vocabulary(walk(SRC), html);
  /** 'public' (aparece nas páginas públicas), 'system' (só no sistema) ou 'unknown' (em nenhum lugar do código). */
  const classify = (name) =>
    knows(publicWords, name) || LIBRARY_PREFIXES.some((prefix) => name.startsWith(prefix))
      ? 'public'
      : knows(allWords, name)
        ? 'system'
        : 'unknown';
  return { publicFiles, publicWords, classify };
}

export async function generatePublicCss() {
  const { publicFiles, classify } = await vocabularies();
  // Fica a regra em que algum seletor só exige classes das páginas públicas.
  const keepRule = (rule) =>
    rule.selectors.some((selector) => requiredClasses(selector).every((name) => classify(name) === 'public'));

  function filter(container) {
    container.each((node) => {
      if (node.type === 'comment') return node.remove();
      if (node.type === 'rule') {
        if (!keepRule(node)) node.remove();
        return;
      }
      if (node.type !== 'atrule') return;
      const name = node.name.toLowerCase();
      if (KEPT_AT_RULES.has(name) || name === 'import') return;
      if (NESTING_AT_RULES.has(name) && node.nodes) {
        filter(node);
        if (!node.nodes.length) node.remove();
        return;
      }
      // At-rule desconhecida: fica como está.
    });
  }

  const files = [...fs.readFileSync(path.join(STYLES, 'index.css'), 'utf8').matchAll(/@import '\.\/([^']+)';/g)].map(
    (match) => match[1]
  );
  const imports = [];
  const parts = [];
  let total = 0;
  for (const file of files) {
    const source = fs.readFileSync(path.join(STYLES, file), 'utf8');
    total += Buffer.byteLength(source);
    const css = postcss.parse(source, { from: path.join(STYLES, file) });
    // @import de fora (fonte, biblioteca) precisa abrir o arquivo final.
    css.walkAtRules('import', (rule) => {
      imports.push(rule.toString());
      rule.remove();
    });
    filter(css);
    const text = css.toString().trim();
    if (text) parts.push(`/* ${file} */\n${text}`);
  }

  const header =
    '/* GERADO por scripts/generate-public-css.mjs — não edite. Rode `npm run theme:dark`. */\n' +
    '/* O CSS do sistema que as páginas públicas usam, na ordem do src/styles/index.css. */\n';
  const output = `${header}${imports.map((rule) => `${rule};`).join('\n')}${imports.length ? '\n' : ''}${parts.join('\n')}\n`;
  fs.writeFileSync(OUTPUT, output);
  return { publicFiles: publicFiles.length, total, bytes: Buffer.byteLength(output) };
}

/**
 * `node scripts/generate-public-css.mjs --explicar crm.css`: por que as classes de um arquivo ficam ou saem
 * (onde cada uma aparece nas páginas públicas). Não grava nada.
 */
async function explain(file) {
  const { publicFiles, publicWords, classify } = await vocabularies();
  const css = postcss.parse(fs.readFileSync(path.join(STYLES, file), 'utf8'));
  const classes = new Set();
  css.walkRules((rule) =>
    rule.selectors.forEach((selector) => requiredClasses(selector).forEach((c) => classes.add(c)))
  );
  const texts = publicFiles.map((item) => [path.relative(root, item), fs.readFileSync(item, 'utf8')]);
  const count = { public: 0, system: 0, unknown: 0 };
  for (const name of [...classes].sort()) {
    const kind = classify(name);
    count[kind]++;
    if (kind === 'system') continue;
    const prefix = publicWords.prefixes.find((item) => name.startsWith(item));
    const where = texts
      .filter(([, text]) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text))
      .map(([item]) => item);
    console.log(
      `${kind === 'public' ? 'fica' : 'sai '} .${name}  ${kind === 'unknown' ? '(não aparece no código)' : prefix && !where.length ? `(prefixo ${prefix})` : where.slice(0, 3).join(', ') || '(biblioteca)'}`
    );
  }
  console.log(`${file}: ${count.public} públicas, ${count.system} só do sistema, ${count.unknown} desconhecidas`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const asked = process.argv.indexOf('--explicar');
  if (asked > 0) await explain(process.argv[asked + 1]);
  else {
    const { publicFiles, total, bytes } = await generatePublicCss();
    console.log(
      `${OUTPUT_NAME}: ${(bytes / 1024).toFixed(0)} KB de ${(total / 1024).toFixed(0)} KB (${publicFiles} arquivos das páginas públicas)`
    );
  }
}
