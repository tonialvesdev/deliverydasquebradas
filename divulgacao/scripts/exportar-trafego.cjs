// Exporta o vídeo de tráfego pago (video/trafego.html) quadro a quadro para MP4, a legenda .srt e as peças
// estáticas (video/posts.html). Roteiro: ROTEIRO-TRAFEGO-PAGO.md.
//   node divulgacao/scripts/exportar-trafego.cjs --formato vertical|feed|wide [--amostras 1,5,10]
//   node divulgacao/scripts/exportar-trafego.cjs --posts
//   Opcional: --destino "E:\VídeosComerciais" copia o resultado para lá.
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require('@playwright/test');

const RAIZ = path.resolve(__dirname, '..');
const VIDEO = path.join(RAIZ, 'video');
const SAIDA = path.join(RAIZ, 'saida');
const LOGO = path.resolve(RAIZ, '../public/favicon.svg');
const FPS = 30;
const DURACAO = 30;

const arg = (nome, padrao = '') => {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : padrao;
};
const FORMATO = ['vertical', 'feed'].includes(arg('formato')) ? arg('formato') : 'wide';
const AMOSTRAS = arg('amostras');
const POSTS = process.argv.includes('--posts');
const DESTINO = arg('destino');
const TAMANHOS = { vertical: [1080, 1920], feed: [1080, 1350], wide: [1920, 1080] };
const [LARGURA, ALTURA] = TAMANHOS[FORMATO];

const TIPOS = {
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain',
  '.svg': 'image/svg+xml'
};

function servir() {
  const servidor = http.createServer((req, res) => {
    const caminho = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    // A logo vem sempre do arquivo oficial do sistema.
    const alvo = caminho.replace(/\\/g, '/') === '/logo.svg' ? LOGO : path.join(VIDEO, caminho);
    if ((alvo !== LOGO && !alvo.startsWith(VIDEO)) || !fs.existsSync(alvo)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(alvo)] || 'application/octet-stream' });
    fs.createReadStream(alvo).pipe(res);
  });
  return new Promise((resolve) => servidor.listen(0, () => resolve(servidor)));
}

/** Legendas do vídeo (as mesmas frases da tela), para subir no Meta Ads ou no YouTube. */
const LEGENDAS = [
  [0, 3, 'Seu delivery ainda perde pedido no WhatsApp?'],
  [3, 8, 'Seu cliente pede sozinho no cardápio digital.'],
  [8, 13, 'Todos os pedidos num quadro só.'],
  [13, 17, 'A cozinha recebe na hora.'],
  [17, 21, 'Entrega com entregador definido em cada pedido.'],
  [21, 26, 'Saiba quem sumiu e chame de volta.'],
  [26, 30, 'MaisPedidos. Teste grátis por 14 dias. maispedidoai.tech']
];
const hora = (s) =>
  `00:00:${String(Math.floor(s)).padStart(2, '0')},${String(Math.round((s % 1) * 1000)).padStart(3, '0')}`;
const srt = () =>
  LEGENDAS.map(([de, ate, texto], i) => `${i + 1}\n${hora(de)} --> ${hora(ate - 0.05)}\n${texto}\n`).join('\n');

function copiar(arquivo) {
  if (!DESTINO) return;
  fs.mkdirSync(DESTINO, { recursive: true });
  const alvo = path.join(DESTINO, path.relative(SAIDA, arquivo));
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.copyFileSync(arquivo, alvo);
  console.log(`Copiado: ${alvo}`);
}

async function exportarVideo(navegador, porta) {
  const pagina = await navegador.newPage({ viewport: { width: LARGURA, height: ALTURA } });
  pagina.on('pageerror', (erro) => console.error('Erro na página:', erro.message));
  await pagina.goto(`http://localhost:${porta}/trafego.html?render=1&formato=${FORMATO}`);
  await pagina.evaluate(() => window.pronto);

  if (AMOSTRAS) {
    const pasta = path.join(SAIDA, `amostras-trafego-${FORMATO}`);
    fs.mkdirSync(pasta, { recursive: true });
    for (const tempo of AMOSTRAS.split(',').map(Number)) {
      await pagina.evaluate((t) => window.seek(t), tempo);
      await pagina.screenshot({ path: path.join(pasta, `${String(tempo).padStart(5, '0')}.png`) });
    }
    console.log(`Amostras em ${pasta}`);
    return;
  }
  const destino = path.join(SAIDA, `maispedidos-demonstracao-${FORMATO}.mp4`);
  const musica = path.join(SAIDA, 'trilha-trafego.wav');
  const ffmpeg = spawn(
    'ffmpeg',
    [
      ...['-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', musica],
      ...['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'],
      ...['-c:v', 'libx264', '-profile:v', 'high', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p'],
      ...['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
      ...['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', destino]
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  );
  const terminou = new Promise((resolve, reject) =>
    ffmpeg.on('exit', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`ffmpeg saiu com ${codigo}`))))
  );
  const total = FPS * DURACAO;
  for (let quadro = 0; quadro < total; quadro++) {
    await pagina.evaluate((t) => window.seek(t), quadro / FPS);
    const imagem = await pagina.screenshot({ type: 'jpeg', quality: 97 });
    if (!ffmpeg.stdin.write(imagem)) await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
    if (quadro % 150 === 0) console.log(`${FORMATO}: ${quadro}/${total}`);
  }
  ffmpeg.stdin.end();
  await terminou;
  console.log(`Pronto: ${destino}`);
  const legenda = path.join(SAIDA, 'maispedidos-demonstracao.srt');
  fs.writeFileSync(legenda, srt());
  copiar(destino);
  copiar(legenda);
}

async function exportarPosts(navegador, porta) {
  const pasta = path.join(SAIDA, 'prints');
  fs.mkdirSync(pasta, { recursive: true });
  const pagina = await navegador.newPage({ viewport: { width: 1080, height: 1350 } });
  pagina.on('pageerror', (erro) => console.error('Erro na página:', erro.message));
  await pagina.goto(`http://localhost:${porta}/posts.html`);
  const nomes = await pagina.evaluate(() => window.pronto);
  for (const [formato, [largura, altura]] of [
    ['feed', [1080, 1350]],
    ['story', [1080, 1920]]
  ]) {
    await pagina.setViewportSize({ width: largura, height: altura });
    for (const [indice, nome] of nomes.entries()) {
      await pagina.evaluate(([i, f]) => window.mostrar(i, f), [indice, formato]);
      const arquivo = path.join(pasta, `${String(indice + 1).padStart(2, '0')}-${nome}-${formato}.png`);
      await pagina.screenshot({ path: arquivo });
      copiar(arquivo);
    }
  }
  console.log(`Peças em ${pasta}`);
}

(async () => {
  fs.mkdirSync(SAIDA, { recursive: true });
  const servidor = await servir();
  const porta = servidor.address().port;
  const navegador = await chromium.launch({ channel: 'chrome' });
  try {
    if (POSTS) await exportarPosts(navegador, porta);
    else await exportarVideo(navegador, porta);
  } finally {
    await navegador.close();
    servidor.close();
  }
})().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
