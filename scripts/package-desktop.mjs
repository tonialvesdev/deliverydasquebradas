import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Gera o instalador (NSIS) e a versão portátil. O NSIS sai com o latest.yml e o .blockmap:
 * copie os três para a pasta downloads/desktop do servidor (MAISPEDIDO_DOWNLOADS_DIR) e os
 * computadores instalados se atualizam sozinhos (ver docs/PUBLICAR-NO-SERVIDOR.md).
 *
 * Assinatura de código: com CSC_LINK (arquivo .pfx ou base64) e CSC_KEY_PASSWORD definidos,
 * o electron-builder assina sozinho. Sem eles, gera sem assinatura (o Windows avisa "editor desconhecido").
 *
 * MAISPEDIDO_RELEASE_DIR escolhe a pasta de saída (o CI usa release-out/).
 */
execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm run desktop:prepare'], { stdio: 'inherit' });
const output = process.env.MAISPEDIDO_RELEASE_DIR?.trim() || path.join(tmpdir(), `MaisPedidoBuild-${Date.now()}`);
// O endereço real das atualizações é definido pelo app ao abrir (desktop/main.cjs); este só faz o build gerar o latest.yml.
const feed = process.env.MAISPEDIDO_UPDATE_URL?.trim() || 'https://servidor-do-maispedido/downloads/desktop';
if (!process.env.CSC_LINK && !process.env.WIN_CSC_LINK)
  console.warn('\n[aviso] Sem CSC_LINK: o instalador sai sem assinatura digital.\n');
// Direto pelo Node, sem cmd.exe: o "/s" do cmd tira aspas e quebraria caminhos com espaço.
const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js');
execFileSync(
  process.execPath,
  [
    cli,
    '--win',
    'nsis',
    'portable',
    '--x64',
    '--publish',
    'never',
    '-c.publish.provider=generic',
    `-c.publish.url=${feed}`,
    `--config.directories.output=${output}`
  ],
  { stdio: 'inherit' }
);
console.log(`\nExecutáveis gerados em: ${output}\n`);
