import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conferirServidor, validarEndereco } from './instalador-clientes.mjs';
import { verifyPackage } from './verificar-pacote.mjs';

/**
 * Instalador da Central DDQ (equipe): npm run desktop:central -- https://app.seudominio.com.br
 *
 * Launcher separado do app da loja: outro appId, outro nome, outro atalho e outro canal de atualização. Os
 * arquivos (instalador, .blockmap e latest.yml) vão para downloads/central no servidor, nunca para
 * downloads/desktop (que é o canal das lojas).
 */
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const parar = (mensagem) => {
  console.error(`\nInstalador da Central NÃO gerado. ${mensagem}\n`);
  process.exit(1);
};
const { origem, erro } = validarEndereco(process.argv[2] ?? process.env.DELIVERYDQ_CLOUD_URL);
if (erro) parar(erro);
const falha = await conferirServidor(origem);
if (falha) parar(falha);

const saida = process.env.DELIVERYDQ_RELEASE_DIR?.trim() || path.join(tmpdir(), `CentralDDQBuild-${Date.now()}`);
const canal = `${origem}/downloads/central`;
const arquivoConfig = path.join(raiz, 'desktop', 'central.json');
writeFileSync(arquivoConfig, `${JSON.stringify({ cloudUrl: origem, updateUrl: canal }, null, 2)}\n`);

// Só o launcher e o atualizador: nada do sistema da loja (interface, servidor local, bibliotecas) entra aqui.
const SEM = [
  'baileys',
  'whatsapp-rust-bridge',
  'libsignal',
  'music-metadata',
  '@anthropic-ai',
  'pg',
  'pg-*',
  'react',
  'react-dom',
  'react-router*',
  'leaflet',
  'react-leaflet',
  '@react-leaflet',
  'qrcode',
  'web-push',
  'zod',
  'express',
  'cors'
];
const configuracao = {
  appId: 'com.deliverydq.central',
  productName: 'CentralDDQ',
  extraMetadata: { main: 'desktop/central-main.cjs', name: 'central-ddq', description: 'Central DDQ' },
  directories: { output: saida },
  files: [
    'desktop/central-main.cjs',
    'desktop/central.json',
    'launcher/deliverydq.ico',
    'package.json',
    ...SEM.map((pacote) => `!**/node_modules/${pacote}/**`)
  ],
  asar: true,
  win: { icon: 'launcher/deliverydq.ico', target: ['nsis'] },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'Central DDQ',
    artifactName: 'CentralDDQ Setup ${version}.${ext}',
    deleteAppDataOnUninstall: false
  },
  publish: { provider: 'generic', url: canal }
};
const arquivoBuilder = path.join(tmpdir(), `central-builder-${Date.now()}.json`);
writeFileSync(arquivoBuilder, JSON.stringify(configuracao));

if (!process.env.CSC_LINK && !process.env.WIN_CSC_LINK)
  console.warn('\n[aviso] Sem CSC_LINK: o instalador sai sem assinatura digital.\n');
try {
  const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js');
  execFileSync(process.execPath, [cli, '--win', 'nsis', '--x64', '--publish', 'never', '--config', arquivoBuilder], {
    cwd: raiz,
    stdio: 'inherit'
  });
} finally {
  // O endereço do build não pode ficar valendo no projeto.
  writeFileSync(arquivoConfig, `${JSON.stringify({ cloudUrl: '', updateUrl: '' }, null, 2)}\n`);
}

const conferencia = verifyPackage(saida);
console.log(`\nVerificados ${conferencia.files} arquivos e ${conferencia.secretsChecked} segredos deste build.`);
if (conferencia.problems.length) {
  console.error('\nO pacote tem dados que não podem ser distribuídos:');
  for (const problema of conferencia.problems) console.error(`- ${problema}`);
  process.exit(1);
}
console.log(`Pacote limpo. A Central abre em ${origem}/central e se atualiza por ${canal}.`);
console.log(`\nInstalador gerado em: ${saida}\n`);
