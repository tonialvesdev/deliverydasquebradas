/**
 * Ilustração do produto quando ainda não há foto. Escolhe o desenho pela
 * categoria (e, se não bastar, pelo nome), para o cardápio nunca mostrar só
 * iniciais num quadrado.
 */
export type ProductArtKind = 'pizza' | 'burger' | 'drink' | 'dessert' | 'combo' | 'meal' | 'dish';

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function productArtKind(category: string, name = ''): ProductArtKind {
  const byText = (text: string): ProductArtKind | null => {
    const value = normalize(text);
    if (/combo|kit|promo/.test(value)) return 'combo';
    if (/pizza|calabresa|marguerita|mussarela|portuguesa|catupiry/.test(value)) return 'pizza';
    if (/hamburg|burger|lanche|sanduiche|smash|x-/.test(value)) return 'burger';
    if (/bebida|refri|suco|drink|agua|cerveja|cha|cafe|refrigerante/.test(value)) return 'drink';
    if (/sobremesa|doce|acai|sorvete|bolo|torta|pudim|brownie/.test(value)) return 'dessert';
    if (/prato|marmita|refeicao|frango|carne|executivo|almoco|porcao/.test(value)) return 'meal';
    return null;
  };
  return byText(category) ?? byText(name) ?? 'dish';
}

const ART: Record<ProductArtKind, JSX.Element> = {
  pizza: (
    <>
      <circle cx="32" cy="32" r="27" fill="#E7A24A" />
      <circle cx="32" cy="32" r="22.5" fill="#D5472D" />
      <path d="M14 30c3-9 11-14 19-13 9 0 16 6 17 15 1 7-4 13-11 15-6 2-12 1-17-2-6-4-9-9-8-15Z" fill="#F7D46B" />
      <circle cx="24" cy="26" r="4" fill="#A9271B" />
      <circle cx="38" cy="23" r="3.6" fill="#A9271B" />
      <circle cx="41" cy="37" r="4" fill="#A9271B" />
      <circle cx="27" cy="40" r="3.6" fill="#A9271B" />
      <ellipse cx="32" cy="32" rx="2.6" ry="1.4" fill="#2F9E5B" transform="rotate(-30 32 32)" />
      <ellipse cx="45" cy="28" rx="2.4" ry="1.3" fill="#2F9E5B" transform="rotate(25 45 28)" />
      <ellipse cx="20" cy="35" rx="2.4" ry="1.3" fill="#2F9E5B" transform="rotate(50 20 35)" />
    </>
  ),
  burger: (
    <>
      <path d="M12 30c0-10 9-17 20-17s20 7 20 17Z" fill="#E59A3C" />
      <g fill="#FFF1D2">
        <ellipse cx="24" cy="21" rx="1.6" ry="1" />
        <ellipse cx="32" cy="18" rx="1.6" ry="1" />
        <ellipse cx="40" cy="21" rx="1.6" ry="1" />
        <ellipse cx="28" cy="25" rx="1.6" ry="1" />
        <ellipse cx="37" cy="25" rx="1.6" ry="1" />
      </g>
      <path d="M10 31h44l-4 4-4-3-4 3-4-3-4 3-4-3-4 3-4-3-4 3-4-3Z" fill="#45A25A" />
      <path d="M12 35h40l-6 6-6-4H12Z" fill="#F6C443" />
      <rect x="11" y="36" width="42" height="7" rx="3.5" fill="#6E3B23" />
      <path d="M12 45h40c0 4-3 7-7 7H19c-4 0-7-3-7-7Z" fill="#D98A2E" />
    </>
  ),
  drink: (
    <>
      <path d="M42 8 36 22" stroke="#E5484D" strokeWidth="3" strokeLinecap="round" />
      <path d="M19 20h26l-3 34a3 3 0 0 1-3 3H25a3 3 0 0 1-3-3Z" fill="#CFE9F7" />
      <path d="M20.6 30h22.8l-2.3 24a2 2 0 0 1-2 2H24.9a2 2 0 0 1-2-2Z" fill="#F29132" />
      <circle cx="27" cy="38" r="1.4" fill="#FFE2B8" />
      <circle cx="35" cy="44" r="1.2" fill="#FFE2B8" />
      <circle cx="30" cy="49" r="1" fill="#FFE2B8" />
      <circle cx="45" cy="21" r="6" fill="#F5D547" />
      <circle cx="45" cy="21" r="4" fill="#FCEB8E" />
    </>
  ),
  dessert: (
    <>
      <path d="M14 34h36l-5 18a4 4 0 0 1-4 3H23a4 4 0 0 1-4-3Z" fill="#F1A7BE" />
      <path d="M14 34h36" stroke="#E07B9C" strokeWidth="3" strokeLinecap="round" />
      <path d="M16 33c0-6 5-10 10-9 1-5 6-8 11-6 5 1 8 6 7 10 4 1 6 3 6 5Z" fill="#FFF6EA" />
      <path
        d="M24 28c3-1 6 0 8 2M34 24c3 0 5 2 6 4"
        stroke="#F0DCC4"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M37 14c1-3 3-5 6-5" stroke="#3F8F4E" strokeWidth="2" strokeLinecap="round" fill="none" />
      <circle cx="36" cy="17" r="4.5" fill="#D7263D" />
    </>
  ),
  combo: (
    <>
      <path d="M8 46 29 12l17 34Z" fill="#E7A24A" />
      <path d="M12 43 29 17l13 26Z" fill="#D5472D" />
      <path d="M14 41 29 19l11 21c-4 3-9 4-14 3-5 0-9-1-12-2Z" fill="#F7D46B" />
      <circle cx="27" cy="31" r="2.6" fill="#A9271B" />
      <circle cx="31" cy="38" r="2.4" fill="#A9271B" />
      <path d="M38 30h18l-2 24a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3Z" fill="#E5484D" />
      <path d="M38.5 36h17" stroke="#FFFFFF" strokeWidth="2.5" />
      <path d="M51 22 48 30" stroke="#3273FF" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  meal: (
    <>
      <circle cx="32" cy="34" r="25" fill="#F3F5F9" />
      <circle cx="32" cy="34" r="20" fill="#FFFFFF" stroke="#E4E8F0" strokeWidth="1.5" />
      <path d="M17 36c0-6 5-10 11-10 5 0 9 4 9 9 0 4-3 7-7 7h-8c-3 0-5-3-5-6Z" fill="#FFFAEE" />
      <path d="M36 25c5-4 13-2 14 4 1 5-3 9-8 9-3 0-5-1-6-3l-4 4-3-3 4-4c-2-2-1-5 3-7Z" fill="#C9762F" />
      <circle cx="27" cy="45" r="3.5" fill="#45A25A" />
      <circle cx="33" cy="47" r="3" fill="#5DB86F" />
      <circle cx="38" cy="44" r="2.6" fill="#45A25A" />
    </>
  ),
  dish: (
    <>
      <path d="M10 46h44" stroke="#9AA6BF" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M14 44a18 18 0 0 1 36 0Z" fill="#D5DCEA" />
      <path
        d="M19 40a13 13 0 0 1 10-11"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
        opacity=".8"
      />
      <circle cx="32" cy="24" r="3" fill="#9AA6BF" />
      <path d="M20 51h24" stroke="#C3CBDA" strokeWidth="3" strokeLinecap="round" />
    </>
  )
};

export function ProductArt({
  category,
  name = '',
  className = ''
}: {
  category: string;
  name?: string;
  className?: string;
}) {
  return (
    <svg
      className={`product-art ${className}`.trim()}
      viewBox="0 0 64 64"
      role="img"
      aria-label={`Ilustração de ${name || category}`}
    >
      {ART[productArtKind(category, name)]}
    </svg>
  );
}
