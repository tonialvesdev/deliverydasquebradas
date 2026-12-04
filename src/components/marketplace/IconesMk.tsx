import type { MarketplaceCategoryId } from '../../utils/marketplace';

/**
 * Ícones de linha do app do cliente (marketplace): categorias, navegação e ações. Traço fino e cor herdada, no lugar
 * dos emojis (visual sóbrio, igual em todo aparelho).
 */

const CATEGORIA: Record<MarketplaceCategoryId, string> = {
  lanches: 'M4 10a8 5 0 0 1 16 0zM3 14h18M5 17h14v1a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z',
  pizza: 'M12 21 3 6a14 14 0 0 1 18 0zM10 10h.01M14 13h.01M11 15h.01',
  acai: 'M6 7h12l-1.5 13h-9zM5 7h14M12 7l2-4',
  marmita: 'M3 8h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 12h18M8 8V5h8v3',
  japonesa: 'M4 14h16M6 14a6 6 0 0 1 12 0M8 18h8M3 6l9 4 9-4',
  hotdog: 'M4 13c0-2 2-3 4-3h8c2 0 4 1 4 3s-2 3-4 3H8c-2 0-4-1-4-3zM6 13c2-1 4 1 6 0s4-1 6 0',
  pastel: 'M3 15a9 9 0 0 1 18 0zM6 15v1M10 15v1M14 15v1M18 15v1',
  doces: 'M5 11h14l-1 9H6zM7 11a5 5 0 0 1 10 0M12 4v2',
  bebidas: 'M8 3h8l-1 18H9zM8 8h8M14 3l2-1',
  saudavel: 'M5 19c0-8 5-13 14-14-1 9-6 14-14 14zM5 19l7-7',
  padaria: 'M4 14c0-5 4-8 8-8s8 3 8 8v4H4zM9 9v9M15 9v9',
  outros: 'M4 9 5 4h14l1 5M4 9v11h16V9M4 9h16'
};

const NAV = {
  inicio: 'M4 11 12 4l8 7v9H4z',
  busca: 'M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM16 16l4 4',
  favoritos: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  pedidos: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  local: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  prato: 'M4 13h16M6 13a6 6 0 0 1 12 0M12 5v2M4 17h16',
  baixo: 'm6 9 6 6 6-6',
  moto: 'M6 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM9 17h6l3-6h-4l-2-4H9M14 7h3',
  relogio: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM12 8v4l3 2'
} as const;

export type IconeNav = keyof typeof NAV;

function Svg({ d, tamanho = 22 }: { d: string; tamanho?: number }) {
  return (
    <svg
      className="mk-icone"
      viewBox="0 0 24 24"
      width={tamanho}
      height={tamanho}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export const IconeCategoria = ({ id, tamanho }: { id: MarketplaceCategoryId; tamanho?: number }) => (
  <Svg d={CATEGORIA[id]} tamanho={tamanho} />
);

export const Icone = ({ nome, tamanho }: { nome: IconeNav; tamanho?: number }) => <Svg d={NAV[nome]} tamanho={tamanho} />;
