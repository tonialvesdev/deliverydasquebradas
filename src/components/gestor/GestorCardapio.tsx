import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api/client';
import type { MenuProduct } from '../../types';
import { money } from '../pdv/orders';
import { isOff, menuCounts, quickMenu, type QuickMenuFilter } from './gestor';

/**
 * Cardápio rápido do gestor: esgotar e repor um item (ou a categoria inteira) sem sair da tela de pedidos. Esgotado
 * continua no cardápio digital, apagado; pausado some. Mudanças de nome, preço e foto continuam no Cardápio.
 */
export function GestorCardapio({ onOpenMenu }: { onOpenMenu: () => void }) {
  const [products, setProducts] = useState<MenuProduct[] | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<QuickMenuFilter>('all');
  const [busy, setBusy] = useState<string[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api
      .storefrontAdmin()
      .then((data) => setProducts(data.products))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o cardápio.'));
  }, []);
  useEffect(load, [load]);

  const categories = useMemo(() => quickMenu(products ?? [], query, filter), [products, query, filter]);
  const counts = menuCounts(products ?? []);

  const change = async (ids: string[], changes: { soldOut?: boolean; available?: boolean }) => {
    setBusy((current) => [...current, ...ids]);
    setError('');
    try {
      setProducts(await api.setProductsAvailability(ids, changes));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar. Tente de novo.');
    } finally {
      setBusy((current) => current.filter((id) => !ids.includes(id)));
    }
  };

  return (
    <section className="gestor-cardapio" aria-label="Cardápio rápido">
      <header className="gestor-barra">
        <div className="gestor-busca">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar item do cardápio"
            aria-label="Buscar item do cardápio"
          />
        </div>
        <div className="gestor-segmento" role="group" aria-label="Mostrar">
          {(
            [
              ['all', 'Todos'],
              ['soldOut', `Esgotados (${counts.soldOut})`],
              ['paused', `Pausados (${counts.paused})`]
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="gestor-link" onClick={onOpenMenu}>
          Editar cardápio completo
        </button>
      </header>
      <p className="gestor-aviso-leve">
        Esgotado: o item continua no cardápio, apagado, e ninguém consegue pedir. Pausado: o item some do cardápio.
      </p>
      {error && (
        <p className="gestor-erro" role="alert">
          {error}
        </p>
      )}
      {products === null ? (
        <p className="gestor-vazio">Carregando o cardápio…</p>
      ) : !categories.length ? (
        <p className="gestor-vazio">{products.length ? 'Nenhum item encontrado.' : 'O cardápio ainda está vazio.'}</p>
      ) : (
        categories.map((category) => {
          const ids = category.products.map((product) => product.id);
          return (
            <section key={category.name} className="gestor-categoria">
              <header>
                <strong>{category.name}</strong>
                <button
                  type="button"
                  disabled={ids.some((id) => busy.includes(id))}
                  onClick={() =>
                    void change(ids, category.allOff ? { soldOut: false, available: true } : { soldOut: true })
                  }
                >
                  {category.allOff ? 'Repor categoria' : 'Esgotar categoria'}
                </button>
              </header>
              <ul>
                {category.products.map((product) => {
                  const saving = busy.includes(product.id);
                  return (
                    <li key={product.id} className={isOff(product) ? 'is-off' : ''}>
                      <span>
                        <strong>{product.name}</strong>
                        <small>{money(product.price)}</small>
                      </span>
                      <em className={!product.available ? 'is-pausado' : product.soldOut ? 'is-esgotado' : 'is-ativo'}>
                        {!product.available ? 'Pausado' : product.soldOut ? 'Esgotado' : 'À venda'}
                      </em>
                      {!product.available ? (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void change([product.id], { available: true })}
                        >
                          Ativar
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void change([product.id], { soldOut: !product.soldOut })}
                        >
                          {product.soldOut ? 'Repor' : 'Esgotar'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </section>
  );
}
