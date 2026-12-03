/**
 * Sons do app do entregador, sintetizados aqui (sem efeitos de terceiros, sem problema de direitos):
 * oferta (toca em repetição por 20 s), moedas (entrega concluída), mensagem, online e offline.
 *
 *   node scripts/gerar-sons.mjs
 *
 * Grava em public/sons/ (app e navegador) e a oferta também em res/raw do app Android (notificação com o app
 * fechado, que repete o som até o entregador tocar).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TAXA = 22050;

/** Gerador pseudoaleatório fixo: as moedas saem iguais a cada geração. */
let semente = 7;
const aleatorio = () => ((semente = (semente * 16807) % 2147483647) - 1) / 2147483646;

function trilha(segundos) {
  return new Float32Array(Math.ceil(segundos * TAXA));
}
const ondas = {
  sine: (fase) => Math.sin(2 * Math.PI * fase),
  triangle: (fase) => 1 - 4 * Math.abs(Math.round(fase - 0.25) - (fase - 0.25)),
  square: (fase) => (fase % 1 < 0.5 ? 0.6 : -0.6)
};

/** Uma nota com ataque curto e queda exponencial (como o esboço em WebAudio). */
function nota(saida, freq, inicio, duracao, tipo = 'sine', volume = 0.22) {
  const primeiro = Math.floor(inicio * TAXA);
  const total = Math.floor((duracao + 0.02) * TAXA);
  for (let i = 0; i < total && primeiro + i < saida.length; i++) {
    const t = i / TAXA;
    const ataque = Math.min(1, t / 0.01);
    const queda = Math.exp((-5 * t) / duracao);
    saida[primeiro + i] += ondas[tipo](freq * t) * volume * ataque * queda;
  }
}

function wav(amostras) {
  let pico = 0;
  for (const valor of amostras) pico = Math.max(pico, Math.abs(valor));
  const ganho = pico > 0.95 ? 0.95 / pico : 1;
  const dados = Buffer.alloc(amostras.length * 2);
  amostras.forEach((valor, i) => dados.writeInt16LE(Math.round(valor * ganho * 32767), i * 2));
  const cabecalho = Buffer.alloc(44);
  cabecalho.write('RIFF', 0);
  cabecalho.writeUInt32LE(36 + dados.length, 4);
  cabecalho.write('WAVEfmt ', 8);
  cabecalho.writeUInt32LE(16, 16);
  cabecalho.writeUInt16LE(1, 20);
  cabecalho.writeUInt16LE(1, 22);
  cabecalho.writeUInt32LE(TAXA, 24);
  cabecalho.writeUInt32LE(TAXA * 2, 28);
  cabecalho.writeUInt16LE(2, 32);
  cabecalho.writeUInt16LE(16, 34);
  cabecalho.write('data', 36);
  cabecalho.writeUInt32LE(dados.length, 40);
  return Buffer.concat([cabecalho, dados]);
}

const sons = {
  // Buzina de duas notas + "plim". Dura 1,4 s: em repetição, vira o toque da oferta.
  oferta: (() => {
    const s = trilha(1.4);
    nota(s, 660, 0, 0.16, 'square', 0.12);
    nota(s, 880, 0.17, 0.16, 'square', 0.12);
    nota(s, 660, 0.36, 0.16, 'square', 0.12);
    nota(s, 880, 0.53, 0.16, 'square', 0.12);
    nota(s, 1320, 0.74, 0.35, 'triangle', 0.18);
    return s;
  })(),
  // Pingos metálicos em cascata (duas parciais desafinadas dão o brilho de metal).
  moedas: (() => {
    const s = trilha(1.7);
    for (let i = 0; i < 9; i++) {
      const t = i * 0.085 + aleatorio() * 0.03;
      const f = 1900 + aleatorio() * 900;
      nota(s, f, t, 0.28, 'triangle', 0.16);
      nota(s, f * 1.51, t, 0.18, 'sine', 0.08);
    }
    nota(s, 2637, 0.85, 0.6, 'triangle', 0.14);
    nota(s, 3520, 0.92, 0.7, 'sine', 0.1);
    return s;
  })(),
  mensagem: (() => {
    const s = trilha(0.45);
    nota(s, 988, 0, 0.12);
    nota(s, 1319, 0.12, 0.22);
    return s;
  })(),
  online: (() => {
    const s = trilha(0.4);
    nota(s, 523, 0, 0.12);
    nota(s, 784, 0.12, 0.2);
    return s;
  })(),
  offline: (() => {
    const s = trilha(0.4);
    nota(s, 784, 0, 0.12);
    nota(s, 523, 0.12, 0.2);
    return s;
  })()
};

const raiz = process.cwd();
const publico = join(raiz, 'public', 'sons');
const raw = join(raiz, 'app-entregador', 'android', 'app', 'src', 'main', 'res', 'raw');
mkdirSync(publico, { recursive: true });
mkdirSync(raw, { recursive: true });
for (const [nome, amostras] of Object.entries(sons)) writeFileSync(join(publico, `${nome}.wav`), wav(amostras));
writeFileSync(join(raw, 'oferta.wav'), wav(sons.oferta));
console.log('Sons gerados em public/sons e no app Android.');
