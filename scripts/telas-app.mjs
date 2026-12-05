/**
 * Pacote de telas dos apps Android (cliente e entregador), que vai DENTRO do .apk e é publicado para os apps já
 * instalados se atualizarem sozinhos (plugin Capgo, modo manual, ver src/apps/appNativo.ts).
 *
 *   npm run telas:cliente        npm run telas:entregador        (--sem-build: usa o dist/ já compilado)
 *
 * 1. Compila o site com DDQ_TELAS_VERSAO (o app sabe qual versão de telas leva).
 * 2. Monta app-<app>/www só com o que a página do app usa (segue os imports a partir do HTML), mais as imagens
 *    públicas.
 * 3. Gera release-apk/<app>-telas-<versao>.zip e release-apk/<app>-telas.json. Publicar: o .zip em
 *    /downloads/<app>/telas/ e o .json como /downloads/<app>/telas.json (ver a skill ddq-capacitor-android).
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';

const app = process.argv[2];
if (!['cliente', 'entregador'].includes(app)) {
  console.error('Use: node scripts/telas-app.mjs cliente|entregador [--sem-build]');
  process.exit(1);
}
const raiz = process.cwd();
const dist = join(raiz, 'dist');
const www = join(raiz, `app-${app}`, 'www');
const saida = join(raiz, 'release-apk');

// Versão das telas: data e hora (sem zeros à esquerda, para ser uma versão válida).
const agora = new Date();
const arquivoVersao = join(dist, 'telas-versao.txt');
// Com --sem-build, a versão é a da última compilação (é ela que ficou gravada no código das telas).
const versao =
  process.argv.includes('--sem-build') && existsSync(arquivoVersao)
    ? readFileSync(arquivoVersao, 'utf8').trim()
    : `${agora.getFullYear()}.${(agora.getMonth() + 1) * 100 + agora.getDate()}.${agora.getHours() * 100 + agora.getMinutes()}`;

if (!process.argv.includes('--sem-build')) {
  execFileSync('npm', ['run', 'build'], {
    cwd: raiz,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, DDQ_TELAS_VERSAO: versao }
  });
  writeFileSync(arquivoVersao, versao);
}

// ---------- só os arquivos que a página usa ----------
const html = readFileSync(join(dist, `${app}.html`), 'utf8');
const usados = new Set();
const fila = [];
const anotar = (nome) => {
  if (!nome || usados.has(nome) || !existsSync(join(dist, 'assets', nome))) return;
  usados.add(nome);
  if (/\.(js|css)$/.test(nome)) fila.push(nome);
};
for (const [, nome] of html.matchAll(/\/assets\/([\w.-]+)/g)) anotar(nome);
while (fila.length) {
  const texto = readFileSync(join(dist, 'assets', fila.pop()), 'utf8');
  for (const [, nome] of texto.matchAll(
    /(?:assets\/|\.\/|\/assets\/)([\w.-]+\.(?:js|css|woff2?|png|jpe?g|webp|svg|gif))/g
  ))
    anotar(nome);
}

rmSync(www, { recursive: true, force: true });
mkdirSync(join(www, 'assets'), { recursive: true });
writeFileSync(join(www, 'index.html'), html);
for (const nome of usados) copyFileSync(join(dist, 'assets', nome), join(www, 'assets', nome));
// Imagens públicas (logos, ícones, fotos de fundo): pequenas, e o código usa várias pelo caminho "/arquivo".
for (const nome of readdirSync(dist)) {
  const caminho = join(dist, nome);
  if (statSync(caminho).isFile() && /\.(png|jpe?g|webp|svg|ico)$/.test(nome)) copyFileSync(caminho, join(www, nome));
}

const tamanho = (pasta) =>
  readdirSync(pasta).reduce((soma, nome) => {
    const caminho = join(pasta, nome);
    return soma + (statSync(caminho).isDirectory() ? tamanho(caminho) : statSync(caminho).size);
  }, 0);

// ---------- .zip e telas.json ----------
mkdirSync(saida, { recursive: true });
const zip = join(saida, `${app}-telas-${versao}.zip`);
execFileSync('python', [
  '-c',
  `
import os, sys, zipfile
origem, destino = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(destino, 'w', zipfile.ZIP_DEFLATED) as z:
    for pasta, _, arquivos in os.walk(origem):
        for nome in arquivos:
            caminho = os.path.join(pasta, nome)
            z.write(caminho, os.path.relpath(caminho, origem))
`,
  www,
  zip
]);
writeFileSync(
  join(saida, `${app}-telas.json`),
  JSON.stringify(
    { versao, arquivo: `/downloads/${app}/telas/${app}-telas-${versao}.zip`, publicadoEm: agora.toISOString() },
    null,
    2
  ) + '\n'
);
mkdirSync(dirname(zip), { recursive: true });
console.log(
  `\nTelas do app ${app}: versão ${versao}, ${usados.size} arquivos de código, ` +
    `${(tamanho(www) / 1_000_000).toFixed(1)} MB (zip ${(statSync(zip).size / 1_000_000).toFixed(1)} MB)\n` +
    `Pacote: ${zip}\nPublique junto: release-apk/${app}-telas.json como /downloads/${app}/telas.json`
);
