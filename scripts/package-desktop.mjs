import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { verifyPackage } from './verificar-pacote.mjs';

/**
 * Gera o instalador (NSIS) e a versão portátil. O NSIS sai com o latest.yml e o .blockmap:
 * copie os três para a pasta downloads/desktop do servidor (DELIVERYDQ_DOWNLOADS_DIR) e os
 * computadores instalados se atualizam sozinhos (ver docs/PUBLICAR-NO-SERVIDOR.md).
 *
 * Assinatura de código: com CSC_LINK (arquivo .pfx ou base64) e CSC_KEY_PASSWORD definidos,
 * o electron-builder assina sozinho. Sem eles, gera sem assinatura (o Windows avisa "editor desconhecido").
 *
 * DELIVERYDQ_RELEASE_DIR escolhe a pasta de saída (o CI usa release-out/).
 */
execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm run desktop:prepare'], { stdio: 'inherit' });
const output = process.env.DELIVERYDQ_RELEASE_DIR?.trim() || path.join(tmpdir(), `DeliveryDasQuebradasBuild-${Date.now()}`);
// O endereço real das atualizações é definido pelo app ao abrir (desktop/main.cjs); este só faz o build gerar o latest.yml.
const feed = process.env.DELIVERYDQ_UPDATE_URL?.trim() || 'https://servidor-do-deliverydq/downloads/desktop';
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

// Nenhum segredo, banco de dados ou dado pessoal pode ir para as lojas: confere o app.asar e falha se achar.
const check = verifyPackage(output);
console.log(`\nVerificados ${check.files} arquivos e ${check.secretsChecked} segredos deste build.`);
if (check.problems.length) {
  console.error('\nO pacote tem dados que não podem ir para as lojas (instalador NÃO deve ser distribuído):');
  for (const problem of check.problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log('Pacote limpo: nenhum segredo, banco de dados ou dado pessoal.');
console.log(
  check.config.cloudUrl
    ? `Abre na nuvem: ${check.config.cloudUrl}`
    : '[aviso] Sem DELIVERYDQ_CLOUD_URL: o app abre "só neste computador". Não distribua este instalador a clientes.'
);
console.log(`\nExecutáveis gerados em: ${output}\n`);
