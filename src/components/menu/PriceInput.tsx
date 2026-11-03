import { useState } from 'react';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import { hasRequiredChoice } from '../../utils/productOptions';

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const priceText = (value: number) => value.toFixed(2).replace('.', ',');

/**
 * Preço editável na própria lista: grava ao sair do campo ou com Enter; Esc desfaz.
 * Preço zero só com escolha obrigatória (o preço vem do tamanho, por exemplo).
 */
export function PriceInput({ product, onCommit }: { product: MenuCatalogProduct; onCommit: (price: number) => void }) {
  const [value, setValue] = useState(priceText(product.price));
  const [error, setError] = useState('');
  const commit = () => {
    // "1.234,50" (ponto de milhar) e "44.90" (ponto decimal) valem; só com vírgula o ponto é milhar.
    const raw = value.trim().replace(/^R\$\s*/, '');
    const price = Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
    if (price === product.price) return setError('');
    const problem =
      !value.trim() || !Number.isFinite(price) || price < 0
        ? 'Preço inválido.'
        : price === 0 && !hasRequiredChoice(product)
          ? 'Preço zero só com escolha obrigatória (ex.: Tamanho).'
          : '';
    if (problem) {
      setError(problem);
      setValue(priceText(product.price));
      return;
    }
    setError('');
    onCommit(Math.round(price * 100) / 100);
  };
  return (
    <span className={`menu-price-input${error ? ' has-error' : ''}`}>
      <span aria-hidden="true">R$</span>
      <input
        inputMode="decimal"
        value={value}
        aria-label={`Preço de ${product.name}`}
        aria-invalid={Boolean(error)}
        title={error || 'Clique para mudar o preço'}
        onChange={(event) => setValue(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
          if (event.key === 'Escape') {
            setValue(priceText(product.price));
            setError('');
          }
        }}
      />
      {product.promotion && <s title="Preço sem a promoção">{money(product.promotion.originalPrice)}</s>}
      {error && (
        <small className="menu-price-error" role="alert">
          {error}
        </small>
      )}
    </span>
  );
}
