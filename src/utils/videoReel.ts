/**
 * Vídeos curtos gerados no navegador de quem usa o sistema. Cada quadro é calculado só a partir do tempo, sem nada
 * aleatório, então o servidor não precisa de navegador nem FFmpeg, e nenhum código escrito por IA é executado.
 * O texto fica entre as áreas onde Instagram e TikTok desenham os próprios botões.
 */

export const REEL = { width: 1080, height: 1920, seconds: 8, fps: 30 };
const SIDE = 96;
/** Margem direita maior: é onde os aplicativos colocam curtir e comentar. */
const RIGHT = 150;
/** Nada de texto abaixo disso: é onde os aplicativos colocam a legenda. */
const SAFE_BOTTOM = 1420;
const FONT = '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

type Measure = (text: string) => number;

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Avanço de 0 a 1 de um movimento que começa em `start` e dura `duration` segundos, freando no final. */
export function eased(time: number, start: number, duration: number) {
  const progress = clamp01((time - start) / duration);
  return 1 - Math.pow(1 - progress, 3);
}

/** Quebra o texto em linhas, sem cortar palavras. Devolve null se não couber em `maxLines`. */
export function wrapLines(measure: Measure, text: string, maxWidth: number, maxLines: number) {
  const lines: string[] = [];
  let current = '';
  for (const word of text.trim().split(/\s+/)) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    if (measure(word) > maxWidth) return null;
    current = word;
  }
  if (current) lines.push(current);
  return lines.length <= maxLines ? lines : null;
}

/**
 * Maior tamanho de letra em que o texto cabe. `measureAt` mede com o tamanho pedido. No menor tamanho, o texto que
 * ainda não couber termina em reticências, porque um título cortado no meio da palavra parece erro.
 */
export function fitText(
  measureAt: (size: number) => Measure,
  text: string,
  maxWidth: number,
  maxLines: number,
  sizes: number[]
) {
  if (!text.trim()) return { size: sizes[0], lines: [''] };
  for (const size of sizes) {
    const lines = wrapLines(measureAt(size), text, maxWidth, maxLines);
    if (lines) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  const measure = measureAt(size);
  const words = text.trim().split(/\s+/);
  while (words.length > 1) {
    words.pop();
    const lines = wrapLines(measure, `${words.join(' ')}…`, maxWidth, maxLines);
    if (lines) return { size, lines };
  }
  return { size, lines: [`${Array.from(text.trim()).slice(0, 12).join('')}…`] };
}

/** Formato de gravação. MP4 primeiro: é o que Instagram e WhatsApp aceitam. WebM só se o navegador não gravar MP4. */
export function recorderFormat(isSupported: (type: string) => boolean) {
  for (const type of ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4'])
    if (isSupported(type)) return { type, extension: 'mp4' as const };
  for (const type of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'])
    if (isSupported(type)) return { type, extension: 'webm' as const };
  return null;
}

function setFont(context: CanvasRenderingContext2D, size: number, weight = 800) {
  context.font = `${weight} ${size}px ${FONT}`;
}
const measurer = (context: CanvasRenderingContext2D, weight: number) => (size: number) => {
  setFont(context, size, weight);
  return (text: string) => context.measureText(text).width;
};

/** Imagem preenchendo a área sem deformar, com a aproximação lenta que mantém o quadro vivo. */
function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  width: number,
  height: number,
  zoom: number
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * zoom;
  const drawnWidth = image.naturalWidth * scale;
  const drawnHeight = image.naturalHeight * scale;
  context.drawImage(image, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
}

/** Linha que sobe de trás de uma máscara: as letras não aparecem soltas nem desbotando. */
function maskedLine(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  size: number,
  progress: number
) {
  const lineHeight = size * 1.16;
  context.save();
  context.beginPath();
  context.rect(0, baseline - lineHeight * 0.88, REEL.width, lineHeight * 1.1);
  context.clip();
  context.fillText(text, x, baseline + (1 - progress) * lineHeight);
  context.restore();
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.fill();
}

export type ProductReel = {
  name: string;
  priceLabel: string;
  callToAction: string;
  storeName: string;
  accent: string;
  image?: HTMLImageElement;
};

/** Reel do produto: a foto ocupa a tela e o nome, o preço e a chamada entram um de cada vez. */
export function drawProductReel(context: CanvasRenderingContext2D, reel: ProductReel, time: number) {
  const { width, height } = REEL;
  const textWidth = width - SIDE - RIGHT;
  context.save();
  context.fillStyle = '#101014';
  context.fillRect(0, 0, width, height);

  if (reel.image) {
    context.globalAlpha = eased(time, 0, 0.7);
    drawCover(context, reel.image, width, height, 1.02 + (time / REEL.seconds) * 0.1);
    context.globalAlpha = 1;
  } else {
    // Sem foto: a cor da loja preenche a parte de cima, para o quadro não ficar vazio.
    const glow = context.createRadialGradient(width * 0.72, 420, 40, width * 0.72, 420, 1050);
    glow.addColorStop(0, reel.accent);
    glow.addColorStop(1, '#101014');
    context.globalAlpha = 0.85 * eased(time, 0, 0.7);
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
    context.globalAlpha = 1;
  }
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';

  const callToAction = fitText(measurer(context, 700), reel.callToAction, textWidth, 1, [52, 46, 40]);
  const store = fitText(measurer(context, 500), reel.storeName, textWidth, 1, [44, 40, 36]);
  const title = fitText(measurer(context, 800), reel.name, textWidth, 3, [118, 104, 92, 80, 68]);

  // Montado de baixo para cima a partir do limite da área segura, para títulos de qualquer tamanho.
  const storeBaseline = SAFE_BOTTOM - 8;
  const callBaseline = storeBaseline - 64;
  const priceHeight = 148;
  const priceTop = callBaseline - 96 - priceHeight;
  const lineHeight = title.size * 1.12;
  const titleTop = priceTop - 44 - title.lines.length * lineHeight;

  // O véu começa acima do título, qualquer que seja o tamanho dele: foto movimentada não atrapalha a leitura.
  const scrim = context.createLinearGradient(0, titleTop - 320, 0, titleTop + 60);
  scrim.addColorStop(0, 'rgba(10,10,14,0)');
  scrim.addColorStop(1, 'rgba(10,10,14,0.9)');
  context.fillStyle = scrim;
  context.fillRect(0, titleTop - 320, width, 380);
  context.fillStyle = 'rgba(10,10,14,0.9)';
  context.fillRect(0, titleTop + 60, width, height - titleTop - 60);

  setFont(context, title.size, 800);
  context.fillStyle = '#ffffff';
  title.lines.forEach((line, index) => {
    maskedLine(
      context,
      line,
      SIDE,
      titleTop + lineHeight * (index + 0.84),
      title.size,
      eased(time, 0.35 + index * 0.14, 0.75)
    );
  });

  const price = eased(time, 1.25, 0.6);
  setFont(context, 84, 800);
  const priceWidth = Math.min(context.measureText(reel.priceLabel).width + 72, textWidth);
  context.save();
  context.globalAlpha = price;
  context.translate(0, (1 - price) * 26);
  context.fillStyle = reel.accent;
  roundedRect(context, SIDE, priceTop, priceWidth, priceHeight, 28);
  context.fillStyle = readableOn(reel.accent);
  context.fillText(reel.priceLabel, SIDE + 36, priceTop + 104, textWidth - 72);
  context.restore();

  const call = eased(time, 2, 0.6);
  context.save();
  context.globalAlpha = call;
  context.translate(0, (1 - call) * 20);
  context.fillStyle = '#ffffff';
  setFont(context, callToAction.size, 700);
  context.fillText(callToAction.lines[0], SIDE, callBaseline);
  context.fillStyle = 'rgba(255,255,255,0.74)';
  setFont(context, store.size, 500);
  context.fillText(store.lines[0], SIDE, storeBaseline);
  context.restore();
  context.restore();
}

/** Texto escuro sobre cor clara e claro sobre cor escura. */
export function readableOn(hex: string) {
  const value = /^#([0-9a-f]{6})$/i.exec(hex)?.[1];
  if (!value) return '#ffffff';
  const [red, green, blue] = [0, 2, 4].map((start) => parseInt(value.slice(start, start + 2), 16));
  return (red * 299 + green * 587 + blue * 114) / 1000 > 150 ? '#101014' : '#ffffff';
}

/** Gerador com semente: os pontos ficam sempre nos mesmos lugares, em qualquer quadro. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export type MilestoneReel = { number: string; label: string; storeName: string; accent: string };
type Point = { fromX: number; fromY: number; toX: number; toY: number; delay: number; alpha: number };

/** Pontos soltos que se juntam no número. Calcular uma vez e reaproveitar em todos os quadros. */
const NUMBER_SIZES = [300, 260, 220, 180];
const NUMBER_CENTER_Y = 820;
const numberCenterX = (REEL.width + SIDE - RIGHT) / 2;

export function milestonePoints(number: string, count = 4200): Point[] {
  const { width, height } = REEL;
  const sample = document.createElement('canvas');
  sample.width = width;
  sample.height = 520;
  const context = sample.getContext('2d', { willReadFrequently: true })!;
  const fit = fitText(measurer(context, 900), number, width - SIDE - RIGHT, 1, NUMBER_SIZES);
  setFont(context, fit.size, 900);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#000';
  context.fillText(fit.lines[0], numberCenterX, 260);
  const { data } = context.getImageData(0, 0, width, 520);
  const filled: [number, number][] = [];
  for (let y = 0; y < 520; y += 3)
    for (let x = 0; x < width; x += 3) if (data[(y * width + x) * 4 + 3] > 128) filled.push([x, y]);

  const random = seeded(number.length * 7919 + 17);
  return Array.from({ length: count }, () => {
    const target = filled.length ? filled[Math.floor(random() * filled.length)] : [width / 2, 260];
    return {
      fromX: random() * width,
      fromY: random() * height,
      toX: target[0],
      toY: NUMBER_CENTER_Y - 260 + target[1],
      delay: random() * 1.3,
      alpha: 0.35 + random() * 0.65
    };
  });
}

/** Reel do marco: cada ponto representa um pedido e todos se juntam no número real da loja. */
export function drawMilestoneReel(
  context: CanvasRenderingContext2D,
  reel: MilestoneReel,
  points: Point[],
  time: number
) {
  const { width, height } = REEL;
  context.save();
  context.fillStyle = '#0d0d12';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  for (const point of points) {
    const progress = eased(time, 0.5 + point.delay, 2.4);
    context.globalAlpha = point.alpha + (1 - point.alpha) * progress;
    const x = point.fromX + (point.toX - point.fromX) * progress;
    const y = point.fromY + (point.toY - point.fromY) * progress;
    context.fillRect(x, y, 3.4, 3.4);
  }
  // Os pontos formam o número, e o texto de verdade aparece por cima: ele precisa ficar nítido no celular.
  const fit = fitText(measurer(context, 900), reel.number, width - SIDE - RIGHT, 1, NUMBER_SIZES);
  setFont(context, fit.size, 900);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.globalAlpha = eased(time, 3, 0.9);
  context.fillText(fit.lines[0], numberCenterX, NUMBER_CENTER_Y);
  context.globalAlpha = 1;

  const line = eased(time, 3.7, 0.9);
  context.fillStyle = reel.accent;
  roundedRect(context, SIDE, 1110, Math.max(1, (width - SIDE - RIGHT) * line), 10, 5);

  const label = eased(time, 4.3, 0.7);
  context.globalAlpha = label;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.fillStyle = '#ffffff';
  const labelFit = fitText(measurer(context, 800), reel.label, width - SIDE - RIGHT, 1, [76, 64, 54]);
  setFont(context, labelFit.size, 800);
  context.fillText(labelFit.lines[0], SIDE, 1216 + (1 - label) * 18);
  context.fillStyle = 'rgba(255,255,255,0.74)';
  const storeFit = fitText(measurer(context, 500), reel.storeName, width - SIDE - RIGHT, 1, [46, 40, 36]);
  setFont(context, storeFit.size, 500);
  context.fillText(storeFit.lines[0], SIDE, 1290 + (1 - label) * 18);
  context.restore();
}

/**
 * Grava o canvas em tempo real. O navegador reduz o ritmo de abas em segundo plano, por isso a tela avisa para
 * manter a aba aberta. Devolve o arquivo e a extensão, ou lança um erro com o motivo.
 */
export function recordCanvas(canvas: HTMLCanvasElement, draw: (time: number) => void) {
  const format = recorderFormat((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type));
  if (!format || typeof canvas.captureStream !== 'function')
    return Promise.reject(
      new Error('Este navegador não consegue gravar vídeo. Use o Chrome, o Edge ou o app para Windows.')
    );
  return new Promise<{ blob: Blob; extension: 'mp4' | 'webm' }>((resolve, reject) => {
    const stream = canvas.captureStream(REEL.fps);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, { mimeType: format.type, videoBitsPerSecond: 10_000_000 });
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () => reject(new Error('A gravação do vídeo falhou. Tente de novo.'));
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve({ blob: new Blob(chunks, { type: format.type.split(';')[0] }), extension: format.extension });
    };
    draw(0);
    recorder.start();
    const began = performance.now();
    const tick = () => {
      const time = (performance.now() - began) / 1000;
      try {
        draw(Math.min(time, REEL.seconds));
      } catch {
        reject(new Error('A gravação do vídeo falhou. Tente de novo.'));
        recorder.stop();
        return;
      }
      if (time < REEL.seconds) window.setTimeout(tick, 1000 / REEL.fps);
      else recorder.stop();
    };
    tick();
  });
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Nome de arquivo sem acentos nem símbolos. */
export const fileSlug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'video';
