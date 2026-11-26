/**
 * Gera todos os ícones do MaisPedidos a partir do logo vetorial (public/favicon.svg), sem fundo:
 *
 *   node scripts/gerar-icones.mjs
 *
 * Usa o Chromium do Playwright para desenhar o SVG em cada tamanho (nítido, com transparência). Saem daqui:
 * - public/favicon-32.png, favicon-48.png, apple-touch-icon.png, icon-192.png, icon-512.png (aba, celular, avisos);
 * - launcher/maispedido.ico (app do computador, bandeja, instalador e launcher: 16 a 256 px no mesmo arquivo);
 * - public/og-default.png (imagem do link compartilhado: o logo no quadro escuro da esquerda).
 * Depois de trocar o .ico: recompilar o launcher (launcher/build.ps1) e gerar o instalador do app.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publico = path.join(raiz, 'public');
const svg = readFileSync(path.join(publico, 'favicon.svg'), 'utf8')
  .replace(/<title>.*?<\/title>/s, '')
  .replace(/<!--.*?-->/gs, '');
// Recorte quadrado em volta do desenho (o logo ocupa x 17–240 e y 47–209 no quadro de 256).
const quadrado = svg.replace('viewBox="0 0 256 256"', 'viewBox="10 10 236 236"');

const navegador = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const pagina = await navegador.newPage();

/** O logo num quadrado transparente de `lado` pixels. */
async function desenhar(lado) {
  await pagina.setViewportSize({ width: lado, height: lado });
  await pagina.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${lado}px;height:${lado}px}</style>${quadrado}`
  );
  return pagina.screenshot({ omitBackground: true });
}

for (const [nome, lado] of [
  ['favicon-32.png', 32],
  ['favicon-48.png', 48],
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512]
]) {
  writeFileSync(path.join(publico, nome), await desenhar(lado));
}

// .ico com as imagens PNG dentro (aceito pelo Windows desde o Vista): cabeçalho, uma entrada por tamanho e os PNGs.
const lados = [16, 24, 32, 48, 64, 128, 256];
const imagens = [];
for (const lado of lados) imagens.push(await desenhar(lado));
const cabecalho = Buffer.alloc(6 + 16 * lados.length);
cabecalho.writeUInt16LE(0, 0);
cabecalho.writeUInt16LE(1, 2);
cabecalho.writeUInt16LE(lados.length, 4);
let posicao = cabecalho.length;
lados.forEach((lado, i) => {
  const entrada = 6 + 16 * i;
  cabecalho.writeUInt8(lado === 256 ? 0 : lado, entrada);
  cabecalho.writeUInt8(lado === 256 ? 0 : lado, entrada + 1);
  cabecalho.writeUInt8(0, entrada + 2);
  cabecalho.writeUInt8(0, entrada + 3);
  cabecalho.writeUInt16LE(1, entrada + 4);
  cabecalho.writeUInt16LE(32, entrada + 6);
  cabecalho.writeUInt32LE(imagens[i].length, entrada + 8);
  cabecalho.writeUInt32LE(posicao, entrada + 12);
  posicao += imagens[i].length;
});
writeFileSync(path.join(raiz, 'launcher', 'maispedido.ico'), Buffer.concat([cabecalho, ...imagens]));

// Imagem do link compartilhado: o quadro escuro da esquerda recebe o logo; o texto e o botão continuam os mesmos.
const og = readFileSync(path.join(publico, 'og-default.png')).toString('base64');
await pagina.setViewportSize({ width: 1200, height: 630 });
await pagina.setContent(`<style>html,body{margin:0}
  .og{position:relative;width:1200px;height:630px;background:url(data:image/png;base64,${og})}
  .quadro{position:absolute;left:92px;top:167px;width:296px;height:296px;border-radius:36px;background:#1b1b1b;display:grid;place-items:center}
  svg{width:232px;height:232px}</style><div class="og"><div class="quadro">${quadrado}</div></div>`);
writeFileSync(path.join(publico, 'og-default.png'), await pagina.screenshot());

await navegador.close();
console.log('Ícones gerados.');
