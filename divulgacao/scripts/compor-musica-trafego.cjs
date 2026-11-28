// Trilha do vídeo de tráfego pago (ROTEIRO-TRAFEGO-PAGO.md, 30 s), com os mesmos instrumentos da trilha original.
// Composta por código: nada de amostra ou faixa de terceiros. Gerada a partir de compor-musica.cjs.
// Eletrônica corporativa a 120 BPM (uma batida a cada 0,5 s), então toda troca de cena cai numa batida.
const fs = require('fs');
const path = require('path');

const TAXA = 48000;
const DURACAO = 30;
const AMOSTRAS = TAXA * DURACAO;
const BATIDA = 0.5;
const esquerda = new Float32Array(AMOSTRAS);
const direita = new Float32Array(AMOSTRAS);

// Trocas de cena do ROTEIRO-TRAFEGO-PAGO.md.
const CORTES = [3, 8, 13, 17, 21];

// Gerador próprio com semente: a trilha sai igual toda vez.
let semente = 20261106;
const ruido = () => {
  semente = (semente * 1664525 + 1013904223) >>> 0;
  return semente / 2147483648 - 1;
};
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

function somar(inicio, dur, panorama, gerar) {
  const a = Math.max(0, Math.floor(inicio * TAXA));
  const b = Math.min(AMOSTRAS, Math.floor((inicio + dur) * TAXA));
  const ganhoE = Math.cos(((panorama + 1) * Math.PI) / 4);
  const ganhoD = Math.sin(((panorama + 1) * Math.PI) / 4);
  for (let i = a; i < b; i++) {
    const valor = gerar((i - a) / TAXA);
    esquerda[i] += valor * ganhoE;
    direita[i] += valor * ganhoD;
  }
}

/** Dente de serra suave: soma de harmônicos, sem o chiado do serrote puro. */
function serra(fase, harmonicos) {
  let soma = 0;
  for (let n = 1; n <= harmonicos; n++) soma += Math.sin(fase * n) / n;
  return soma * 0.55;
}

function acorde(inicio, dur, notas, volume, brilhoDe, brilhoAte) {
  notas.forEach((nota, i) => {
    [-0.07, 0.07].forEach((desafinar, lado) => {
      const f = hz(nota + desafinar);
      const panorama = lado === 0 ? -0.5 : 0.5;
      somar(inicio, dur + 0.4, panorama, (t) => {
        const entrada = Math.min(1, t / 0.25);
        const fim = t > dur ? Math.max(0, 1 - (t - dur) / 0.4) : 1;
        const harmonicos = Math.round(brilhoDe + ((brilhoAte - brilhoDe) * t) / (dur + 0.4));
        return (serra(2 * Math.PI * f * t + i, harmonicos) * volume * entrada * fim) / notas.length;
      });
    });
  });
}

function bumbo(inicio, volume = 0.9) {
  somar(inicio, 0.3, 0, (t) => {
    const fase = 2 * Math.PI * (48 * t + (90 / 28) * (1 - Math.exp(-t * 28)));
    return Math.sin(fase) * Math.exp(-t * 11) * volume;
  });
}

function palma(inicio, volume = 0.22) {
  somar(inicio, 0.2, 0, (t) => {
    const repique = t < 0.03 ? 0.6 + 0.4 * Math.sin(t * 900) : 1;
    return ruido() * Math.exp(-t * 22) * repique * volume;
  });
}

function chimbal(inicio, panorama, volume) {
  let anterior = 0;
  somar(inicio, 0.08, panorama, (t) => {
    const r = ruido();
    const agudo = r - anterior; // Só o agudo do ruído.
    anterior = r;
    return agudo * Math.exp(-t * 70) * volume;
  });
}

function baixo(inicio, dur, nota, volume = 0.3) {
  const f = hz(nota);
  somar(inicio, dur, 0, (t) => {
    const envelope = Math.min(1, t / 0.008) * Math.max(0, 1 - t / dur) ** 0.6;
    return (Math.sin(2 * Math.PI * f * t) + 0.35 * serra(2 * Math.PI * f * t, 5)) * envelope * volume;
  });
}

function arpejo(inicio, nota, panorama, volume) {
  const f = hz(nota);
  somar(inicio, 0.3, panorama, (t) => {
    const fase = 2 * Math.PI * f * t;
    const corpo =
      Math.sin(fase) + 0.4 * Math.sin(2 * fase) * Math.exp(-t * 14) + 0.2 * Math.sin(3 * fase) * Math.exp(-t * 22);
    return corpo * Math.exp(-t * 11) * Math.min(1, t / 0.003) * volume;
  });
}

/** Sobe o ruído antes de uma troca importante. */
function subida(fim, dur, volume) {
  let filtro = 0;
  somar(fim - dur, dur, 0, (t) => {
    const p = t / dur;
    const r = ruido();
    filtro += (r - filtro) * (0.02 + p * p * 0.6);
    return filtro * p * p * volume;
  });
}

/** Marca a troca de cena: um golpe grave com um brilho curto. */
function impacto(momento, volume = 0.5) {
  somar(momento, 1.6, 0, (t) => {
    const grave = Math.sin(2 * Math.PI * 42 * t) * Math.exp(-t * 3.2);
    return grave * volume;
  });
  let filtro = 0;
  somar(momento, 0.7, 0, (t) => {
    const r = ruido();
    filtro += (r - filtro) * 0.35;
    return (r - filtro) * Math.exp(-t * 7) * volume * 0.3;
  });
}

// Lá menor: Am, F, C, G. Dois segundos por acorde, e uma frase a cada 8 s.
const HARMONIA = [
  { acorde: [57, 60, 64], baixo: 33, arpejo: [69, 72, 76, 81, 76, 72, 69, 72] },
  { acorde: [53, 57, 60], baixo: 29, arpejo: [65, 69, 72, 77, 72, 69, 65, 69] },
  { acorde: [55, 60, 64], baixo: 36, arpejo: [67, 72, 76, 79, 76, 72, 67, 72] },
  { acorde: [55, 59, 62], baixo: 31, arpejo: [67, 71, 74, 79, 74, 71, 67, 71] }
];
const harmoniaEm = (tempo) => HARMONIA[Math.floor(tempo / 2) % HARMONIA.length];

// Gancho (0 a 3 s): o som abre com o golpe e o arpejo já andando (anúncio não pode começar morno).
impacto(0.05, 0.6);
for (let t = 0; t < 3; t += 2) acorde(t, 2, harmoniaEm(t).acorde, 0.3, 3, 6);
for (let t = 0; t < 3; t += 0.25) {
  const nota = harmoniaEm(t).arpejo[Math.round((t % 2) / 0.25) % 8];
  arpejo(t, nota, Math.sin(t * 3) * 0.5, 0.06 + t * 0.012);
}
subida(3, 2, 0.4);

// Demonstração (3 a 26 s): a batida entra no cardápio e cresce em camadas.
for (let t = 3; t < 26; t += BATIDA) bumbo(t, t < 13 ? 0.78 : 0.86);
for (let t = 3; t < 26; t += 2) acorde(t, 2, harmoniaEm(t).acorde, t < 17 ? 0.26 : 0.32, 4, t < 17 ? 7 : 11);
for (let t = 3; t < 26; t += 0.25) {
  const dentro = t - Math.floor(t / 0.5) * 0.5 > 0.01;
  if (dentro) baixo(t, 0.22, harmoniaEm(t).baixo, 0.3);
  const nota = harmoniaEm(t).arpejo[Math.round((t % 2) / 0.25) % 8];
  arpejo(t, nota, Math.sin(t * 3) * 0.6, t < 13 ? 0.08 : t < 21 ? 0.1 : 0.11);
}
for (let t = 8; t < 26; t += 1) palma(t + 0.5);
for (let t = 8; t < 26; t += 0.25) chimbal(t, Math.sin(t * 7) * 0.3, (t * 4) % 2 === 1 ? 0.11 : 0.06);

CORTES.forEach((corte) => impacto(corte, 0.42));
subida(13, 1.5, 0.22);
subida(26, 2.5, 0.42);

// Chamada (26 a 30 s): acorde aberto que fica no ar e some no fim.
impacto(26, 0.65);
const FINAL = [45, 57, 60, 64, 69, 72];
FINAL.forEach((nota, i) => {
  [-0.09, 0.09].forEach((desafinar, lado) => {
    const f = hz(nota + desafinar);
    somar(26, 4, lado === 0 ? -0.6 : 0.6, (t) => {
      const fim = Math.max(0, 1 - t / 4.2) ** 1.4;
      return (serra(2 * Math.PI * f * t + i, 6) * fim * 0.34) / FINAL.length;
    });
  });
});
[81, 76, 72, 69].forEach((nota, i) => arpejo(26 + i * 0.25, nota, i % 2 ? 0.4 : -0.4, 0.16));

// Compressão de batida: o som abaixa um pouco a cada bumbo, de 3 a 26 s.
for (let i = Math.floor(3 * TAXA); i < Math.floor(26 * TAXA); i++) {
  const fase = ((i / TAXA) % BATIDA) / BATIDA;
  const ganho = 0.62 + 0.38 * Math.min(1, fase * 2.4);
  esquerda[i] *= 0.5 + 0.5 * ganho;
  direita[i] *= 0.5 + 0.5 * ganho;
}

// Limite suave e fim sem clique.
let pico = 0;
for (let i = 0; i < AMOSTRAS; i++) pico = Math.max(pico, Math.abs(esquerda[i]), Math.abs(direita[i]));
const normal = 1.15 / pico;
const limite = (v) => Math.tanh(v * normal) * 0.89;

const dados = Buffer.alloc(AMOSTRAS * 4);
for (let i = 0; i < AMOSTRAS; i++) {
  const fim = Math.min(1, (AMOSTRAS - i) / (TAXA * 0.05));
  dados.writeInt16LE(Math.round(limite(esquerda[i]) * fim * 32767), i * 4);
  dados.writeInt16LE(Math.round(limite(direita[i]) * fim * 32767), i * 4 + 2);
}
const cabecalho = Buffer.alloc(44);
cabecalho.write('RIFF', 0);
cabecalho.writeUInt32LE(36 + dados.length, 4);
cabecalho.write('WAVEfmt ', 8);
cabecalho.writeUInt32LE(16, 16);
cabecalho.writeUInt16LE(1, 20);
cabecalho.writeUInt16LE(2, 22);
cabecalho.writeUInt32LE(TAXA, 24);
cabecalho.writeUInt32LE(TAXA * 4, 28);
cabecalho.writeUInt16LE(4, 32);
cabecalho.writeUInt16LE(16, 34);
cabecalho.write('data', 36);
cabecalho.writeUInt32LE(dados.length, 40);

const SAIDA = path.resolve(__dirname, '../saida');
fs.mkdirSync(SAIDA, { recursive: true });
fs.writeFileSync(path.join(SAIDA, 'trilha-trafego.wav'), Buffer.concat([cabecalho, dados]));
console.log('Trilha salva em', path.join(SAIDA, 'trilha-trafego.wav'));
