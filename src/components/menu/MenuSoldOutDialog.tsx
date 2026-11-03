import { useEffect, useRef } from 'react';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import { productsOf, type EditableCategory } from './menuEditor';

type Props = {
  products: MenuCatalogProduct[];
  categories: EditableCategory[];
  /** Libera os produtos (tira o "esgotado" e a pausa). */
  onRelease: (ids: string[]) => void;
  onReleaseCategory: (id: string) => void;
  onClose: () => void;
};

export const isOff = (product: MenuCatalogProduct) => Boolean(product.soldOut) || product.available === false;

/** Tudo o que está fora de venda (esgotado, pausado ou categoria pausada) num lugar só. */
export function MenuSoldOutDialog({ products, categories, onRelease, onReleaseCategory, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const groups = categories
    .map((category) => ({ category, items: productsOf(products, category.name).filter(isOff) }))
    .filter((group) => group.items.length || group.category.paused);
  const allIds = groups.flatMap((group) => group.items.map((item) => item.id));

  return (
    <dialog
      ref={dialogRef}
      className="menu-dialog menu-soldout-dialog"
      aria-labelledby="menu-soldout-title"
      onClose={onClose}
    >
      <header>
        <h2 id="menu-soldout-title">Esgotados e pausados</h2>
        <button type="button" aria-label="Fechar" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="menu-dialog-body">
        {!groups.length ? (
          <p className="menu-soldout-empty">Tudo à venda: nenhum item esgotado ou pausado.</p>
        ) : (
          groups.map(({ category, items }) => (
            <section key={category.id} className="menu-soldout-group">
              <header>
                <strong>{category.name}</strong>
                {category.paused ? (
                  <button type="button" onClick={() => onReleaseCategory(category.id)}>
                    Liberar categoria
                  </button>
                ) : (
                  <small>
                    {items.length} {items.length === 1 ? 'item' : 'itens'}
                  </small>
                )}
              </header>
              {category.paused && (
                <p className="menu-soldout-note">Categoria pausada: nada dela aparece para o cliente.</p>
              )}
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <span>{item.name}</span>
                    <em className={item.soldOut ? 'is-soldout' : 'is-paused'}>
                      {item.soldOut ? 'Esgotado' : 'Pausado'}
                    </em>
                    <button type="button" onClick={() => onRelease([item.id])}>
                      Liberar
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      <footer>
        <button type="button" onClick={onClose}>
          Pronto
        </button>
        {allIds.length > 0 && (
          <button type="button" className="is-primary" onClick={() => onRelease(allIds)}>
            Liberar todos os itens ({allIds.length})
          </button>
        )}
      </footer>
    </dialog>
  );
}
