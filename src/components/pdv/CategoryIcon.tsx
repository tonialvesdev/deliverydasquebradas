import { comparable } from './orders';

/** Ícone de traço da categoria do cardápio, escolhido pelo nome. */
export function CategoryIcon({ category }: { category: string }) {
  const normalized = comparable(category);
  const icon =
    normalized === 'todos'
      ? 'all'
      : /pizza/.test(normalized)
        ? 'pizza'
        : /combo/.test(normalized)
          ? 'combo'
          : /bebida|refrigerante|suco|drink/.test(normalized)
            ? 'drink'
            : /sobremesa|doce|acai|sorvete/.test(normalized)
              ? 'dessert'
              : /hamburg|lanche|sanduiche/.test(normalized)
                ? 'burger'
                : /frango|prato|marmita|refeicao/.test(normalized)
                  ? 'meal'
                  : 'tag';

  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      {icon === 'all' && (
        <>
          <rect x="5" y="5" width="8" height="8" rx="2" />
          <rect x="19" y="5" width="8" height="8" rx="2" />
          <rect x="5" y="19" width="8" height="8" rx="2" />
          <rect x="19" y="19" width="8" height="8" rx="2" />
        </>
      )}
      {icon === 'pizza' && (
        <>
          <path d="M16 4a12 12 0 0 1 11.3 8L7.1 25.5A12 12 0 0 1 16 4Z" />
          <path d="M9.8 21.6a21 21 0 0 0 14.8-9.9" />
          <circle cx="16.5" cy="11.5" r="1.5" />
          <circle cx="13.2" cy="17" r="1.5" />
        </>
      )}
      {icon === 'combo' && (
        <>
          <path d="M5 11h14l-1.3 15H6.3L5 11Z" />
          <path d="M8 11V8.5A3.5 3.5 0 0 1 11.5 5h1A3.5 3.5 0 0 1 16 8.5V11" />
          <path d="M22 13h5l-1 13h-5l-1-13h2Zm0 0 2-6h4" />
        </>
      )}
      {icon === 'drink' && (
        <>
          <path d="M8 10h15l-1.5 17h-12L8 10Z" />
          <path d="m17 10 2-6h6" />
          <path d="M10 15h12" />
        </>
      )}
      {icon === 'dessert' && (
        <>
          <path d="M5 24h22" />
          <path d="M7 24 10 12h14l3 12H7Z" />
          <path d="M10 17h15" />
          <path d="M12 12c0-3 2-5 4-5 1.5 0 2.5.7 3 2" />
          <circle cx="20.5" cy="7" r="2" />
        </>
      )}
      {icon === 'burger' && (
        <>
          <path d="M6 14c.8-5 4.2-8 10-8s9.2 3 10 8H6Z" />
          <path d="M5 17h22" />
          <path d="m7 20 3 3 4-3 4 3 4-3 3 3" />
          <path d="M6 26h20" />
        </>
      )}
      {icon === 'meal' && (
        <>
          <path d="M5 22h22" />
          <path d="M8 22a8 8 0 0 1 16 0" />
          <path d="M16 10V7" />
          <path d="M13 7h6" />
          <path d="M4 26h24" />
        </>
      )}
      {icon === 'tag' && (
        <>
          <path d="m5 17 12-12h9v9L14 26 5 17Z" />
          <circle cx="21.5" cy="9.5" r="1.5" />
        </>
      )}
    </svg>
  );
}
