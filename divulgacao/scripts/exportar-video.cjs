// Exporta divulgacao/video/index.html quadro a quadro para MP4. Como usar: ver divulgacao/CLAUDE.md.
//   node divulgacao/scripts/exportar-video.cjs [--formato wide|vertical] [--cta "texto"] [--musica arquivo] [--amostras 10.5,20,...]
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require('@playwright/test');

const RAIZ = path.resolve(__dirname, '..');
const VIDEO = path.join(RAIZ, 'video');
const SAIDA = path.join(RAIZ, 'saida');
const FPS = 30;
const DURACAO = 45;

const arg = (nome, padrao = '') => {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : padrao;
};
const FORMATO = arg('formato', 'wide');
const CTA = arg('cta');
const AMOSTRAS = arg('amostras');
const VERTICAL = FORMATO === 'vertical';
const [LARGURA, ALTURA] = VERTICAL ? [1080, 1920] : [1920, 1080];

const TIPOS = { '.html': 'text/html', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.txt': 'text/plain' };

function servir() {
  const servidor = http.createServer((req, res) => {
    const caminho = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const alvo = path.join(VIDEO, caminho === path.sep ? 'index.html' : caminho);
    if (!alvo.startsWith(VIDEO) || !fs.existsSync(alvo)) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(alvo)] || 'application/octet-stream' });
    fs.createReadStream(alvo).pipe(res);
  });
  return new Promise((resolve) => servidor.listen(0, () => resolve(servidor)));
}

(async () => {
  fs.mkdirSync(SAIDA, { recursive: true });
  const servidor = await servir();
  const consulta = new URLSearchParams({ render: '1', formato: FORMATO });
  if (CTA) consulta.set('cta', CTA);
  const navegador = await chromium.launch({ channel: 'chrome' });
  const pagina = await navegador.newPage({ viewport: { width: LARGURA, height: ALTURA } });
  pagina.on('pageerror', (erro) => console.error('Erro na página:', erro.message));
  await pagina.goto(`http://localhost:${servidor.address().port}/index.html?${consulta}`);
  await pagina.evaluate(() => window.pronto);

  if (AMOSTRAS) {
    const pasta = path.join(SAIDA, `amostras-${FORMATO}`);
    fs.mkdirSync(pasta, { recursive: true });
    for (const tempo of AMOSTRAS.split(',').map(Number)) {
      await pagina.evaluate((t) => window.seek(t), tempo);
      await pagina.screenshot({ path: path.join(pasta, `${String(tempo).padStart(5, '0')}.png`) });
    }
  } else {
    const destino = path.join(SAIDA, `maispedidos-apresentacao-${VERTICAL ? 'vertical' : 'horizontal'}.mp4`);
    const musica = path.resolve(arg('musica', path.join(SAIDA, 'trilha.wav')));
    const ffmpeg = spawn(
      'ffmpeg',
      [
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(FPS),
        '-c:v',
        'mjpeg',
        '-i',
        '-',
        '-i',
        musica,
        '-vf',
        'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
        '-c:v',
        'libx264',
        '-profile:v',
        'high',
        '-crf',
        '17',
        '-preset',
        'medium',
        '-pix_fmt',
        'yuv420p',
        '-color_range',
        'tv',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        destino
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
      if (quadro % 150 === 0) console.log(`${quadro}/${total}`);
    }
    ffmpeg.stdin.end();
    await terminou;
    console.log(`Pronto: ${destino}`);
  }
  await navegador.close();
  servidor.close();
})().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
