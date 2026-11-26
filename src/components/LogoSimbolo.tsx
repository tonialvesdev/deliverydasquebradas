import { useId } from 'react';

/** Desenho do logo (o mesmo de public/favicon.svg): riscos de velocidade, o P em degradê e o hambúrguer. */
export const LOGO_P =
  'M 91.1 47.6 193.1 47.6 202.3 49.3 212.2 53.3 219.7 58.3 228.0 66.7 233.8 75.7 237.9 86.5 239.6 97.3 238.8 113.1 234.6 128.0 230.5 136.3 217.2 152.0 211.4 156.2 195.7 162.8 184.0 164.5 137.6 164.5 135.1 166.9 134.2 170.2 128.5 206.7 126.8 208.4 96.1 208.4 119.3 74.1 115.2 70.0 90.3 70.0 87.0 65.8 87.0 60.0 88.7 51.7 Z M 165.0 70.8 179.0 70.8 190.7 73.3 203.1 80.7 209.8 89.1 212.2 94.8 212.2 110.6 217.2 113.9 217.2 118.8 212.2 123.0 211.4 131.3 206.4 137.9 201.4 140.5 140.1 140.5 135.9 138.8 131.8 134.6 130.2 130.5 130.2 123.0 125.2 119.7 124.3 116.4 125.2 113.9 129.3 110.6 130.9 104.0 130.2 96.5 133.5 89.1 140.9 80.7 148.4 75.7 Z';
const HAMBURGUER =
  'M 165.0 70.8 179.0 70.8 190.7 73.3 203.1 80.7 209.8 89.1 212.2 94.8 212.2 110.6 217.2 113.9 217.2 118.8 212.2 123.0 211.4 131.3 206.4 137.9 201.4 140.5 140.1 140.5 135.9 138.8 131.8 134.6 130.2 130.5 130.2 123.0 125.2 119.7 124.3 116.4 125.2 113.9 129.3 110.6 130.9 104.0 130.2 96.5 133.5 89.1 140.9 80.7 148.4 75.7 Z';
const RECHEIO = [
  'M 140.9 102.3 202.3 102.3 203.1 109.8 181.5 110.6 174.1 114.8 169.1 114.8 162.5 110.6 140.1 110.6 138.4 105.6 Z',
  'M 138.4 123.0 203.1 123.0 203.1 127.1 199.0 131.3 142.6 131.3 140.1 129.7 Z'
];
const RISCOS = [
  { x: 38.5, y: 82.0, width: 58.9, height: 15.8, rx: 7.8 },
  { x: 16.9, y: 115.1, width: 74.7, height: 16.5, rx: 8.3 },
  { x: 48.4, y: 148.3, width: 37.3, height: 16.5, rx: 8.3 }
];

/**
 * Símbolo do MaisPedidos em SVG, com o degradê do logo novo (2026-11-26). `animado` desenha o contorno do P e depois
 * preenche o logo, com os riscos de velocidade entrando da esquerda (abertura da página inicial).
 */
export function LogoSimbolo({ className, animado = false }: { className?: string; animado?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="0 0 256 256" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-p`} gradientUnits="userSpaceOnUse" x1="96" y1="44" x2="226" y2="200">
          <stop offset="0" stopColor="#eaff2c" />
          <stop offset=".45" stopColor="#a6f514" />
          <stop offset="1" stopColor="#3ccc0c" />
        </linearGradient>
        <linearGradient id={`${id}-r`} gradientUnits="userSpaceOnUse" x1="16" y1="0" x2="98" y2="0">
          <stop offset="0" stopColor="#e2ff2a" />
          <stop offset="1" stopColor="#7ced12" />
        </linearGradient>
      </defs>
      <g className={animado ? 'lp-logo-fill' : undefined}>
        {RISCOS.map((risco) => (
          <rect key={risco.y} {...risco} fill={`url(#${id}-r)`} />
        ))}
        <path fill={`url(#${id}-p)`} fillRule="evenodd" d={LOGO_P} />
        <path fill="none" stroke="#2aa60c" strokeWidth="7" strokeLinejoin="round" d={HAMBURGUER} />
        <path fill="#ffffff" d={HAMBURGUER} />
        {RECHEIO.map((faixa) => (
          <path key={faixa} fill="#3fc90d" d={faixa} />
        ))}
      </g>
      {animado && <path className="lp-logo-line" d={LOGO_P} />}
    </svg>
  );
}
