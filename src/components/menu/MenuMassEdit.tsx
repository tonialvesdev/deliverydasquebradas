import { useMemo, useState } from 'react';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import { adjustPrice, menuProblems, PROBLEM_LABEL, scheduleText, type MenuProblem } from '../../utils/cardapio';
import { hasRequiredChoice } from '../../utils/productOptions';
import { ProductArt } from '../ProductArt';
import { moveToCategory, updateProducts } from './menuEditor';
import { PriceInput } from './PriceInput';

export type StatusFilter = 'all' | 'on' | 'soldout' | 'paused';
export type ProblemFilter = 'all' | MenuProblem;

type Props = {
  products: MenuCatalogProduct[];
  categories: string[];
  initialProblem?: ProblemFilter;
  onChange: (products: MenuCatalogProduct[], message: string) => void;
  onEdit: (product: MenuCatalogProduct) => void;
  /** Aviso sem mudar nada (ex.: reajuste recusado). */
  onMessage: (message: string) => void;
};

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const status = (product: MenuCatalogProduct): Exclude<StatusFilter, 'all'> =>
  product.available === false ? 'paused' : product.soldOut ? 'soldout' : 'on';
const STATUS_LABEL = { on: 'À venda', soldout: 'Esgotado', paused: 'Pausado' } as const;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Todos os itens numa tabela: filtrar, marcar vários e mudar de uma vez (esgotar, pausar, preço, categoria). */
export function MenuMassEdit({ products, categories, initialProblem = 'all', onChange, onEdit, onMessage }: Props) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [problem, setProblem] = useState<ProblemFilter>(initialProblem);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adjustMode, setAdjustMode] = useState<'percent' | 'amount'>('percent');
  const [adjustValue, setAdjustValue] = useState('');
  const [target, setTarget] = useState('');

  const visible = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return products.filter(
      (product) =>
        (!term || `${product.name} ${product.description}`.toLocaleLowerCase('pt-BR').includes(term)) &&
        (category === 'all' || product.category === category) &&
        (statusFilter === 'all' || status(product) === statusFilter) &&
        (problem === 'all' || menuProblems(product).includes(problem))
    );
  }, [products, search, category, statusFilter, problem]);

  // Só conta o que está marcado E aparece no filtro: a ação nunca pega item escondido.
  const chosen = new Set(visible.filter((product) => selected.has(product.id)).map((product) => product.id));
  const allChecked = visible.length > 0 && chosen.size === visible.length;
  const apply = (next: MenuCatalogProduct[], message: string) => {
    onChange(next, message);
    setSelected(new Set());
  };
  const count = plural(chosen.size, 'item', 'itens');
  // "1 item esgotado" / "3 itens esgotados".
  const done = (word: string) => `${count} ${word}${chosen.size === 1 ? '' : 's'}`;

  const bulkPrice = () => {
    // Aceita "10", "10%", "-5", "2,50" e "R$ 2,50".
    const value = Number(adjustValue.replace(/%|R\$|\s/g, '').replace(',', '.'));
    if (!Number.isFinite(value) || value === 0)
      return onMessage('Reajuste inválido: use um número, como 10 (aumenta 10%) ou -5 (desconta 5%).');
    const next = updateProducts(products, chosen, (product) => ({
      ...product,
      price: adjustPrice(product.price, adjustMode, value)
    }));
    // Item sem escolha obrigatória não pode ficar com preço zero (o servidor recusaria o cardápio todo).
    if (next.some((product) => chosen.has(product.id) && product.price <= 0 && !hasRequiredChoice(product)))
      return onMessage('O reajuste deixaria algum item com preço zero. Use um desconto menor.');
    const label =
      adjustMode === 'percent'
        ? `${value > 0 ? '+' : ''}${value}%`
        : `${value > 0 ? '+' : '−'} ${money(Math.abs(value))}`;
    apply(next, `Preço de ${count} reajustado (${label}).`);
    setAdjustValue('');
  };

  return (
    <section className="menu-mass" aria-label="Edição em massa">
      <div className="menu-mass-filters">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar pelo nome ou descrição"
          aria-label="Buscar item"
        />
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Categoria">
          <option value="all">Todas as categorias</option>
          {categories.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
          aria-label="Situação"
        >
          <option value="all">Qualquer situação</option>
          <option value="on">À venda</option>
          <option value="soldout">Esgotados</option>
          <option value="paused">Pausados</option>
        </select>
        <select
          value={problem}
          onChange={(event) => setProblem(event.target.value as ProblemFilter)}
          aria-label="O que falta no cadastro"
        >
          <option value="all">Cadastro: todos</option>
          <option value="photo">Sem foto</option>
          <option value="description">Sem descrição</option>
        </select>
      </div>

      {chosen.size > 0 && (
        <div className="menu-mass-bar" role="region" aria-label="Ações nos itens marcados">
          <strong>{done('marcado')}</strong>
          <button
            type="button"
            onClick={() =>
              apply(
                updateProducts(products, chosen, (product) => ({ ...product, soldOut: true })),
                `${done('esgotado')}.`
              )
            }
          >
            Esgotar
          </button>
          <button
            type="button"
            onClick={() =>
              apply(
                updateProducts(products, chosen, (product) => ({ ...product, soldOut: false, available: true })),
                `${count} à venda de novo.`
              )
            }
          >
            Liberar
          </button>
          <button
            type="button"
            onClick={() =>
              apply(
                updateProducts(products, chosen, (product) => ({ ...product, available: false })),
                `${done('pausado')}.`
              )
            }
          >
            Pausar
          </button>
          <span className="menu-mass-group">
            <select
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              aria-label="Mover para a categoria"
            >
              <option value="">Mover para…</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!target}
              onClick={() => {
                apply(moveToCategory(products, chosen, target), `${done('movido')} para ${target}.`);
                setTarget('');
              }}
            >
              Mover
            </button>
          </span>
          <span className="menu-mass-group">
            <select
              value={adjustMode}
              onChange={(event) => setAdjustMode(event.target.value as 'percent' | 'amount')}
              aria-label="Tipo de reajuste"
            >
              <option value="percent">Reajustar %</option>
              <option value="amount">Reajustar R$</option>
            </select>
            <input
              inputMode="decimal"
              value={adjustValue}
              onChange={(event) => setAdjustValue(event.target.value)}
              placeholder={adjustMode === 'percent' ? 'ex.: 10 ou -5' : 'ex.: 2 ou -1,50'}
              aria-label="Valor do reajuste"
            />
            <button type="button" disabled={!adjustValue.trim()} onClick={bulkPrice}>
              Aplicar
            </button>
          </span>
          <button
            type="button"
            className="is-danger"
            onClick={() => {
              if (window.confirm(`Excluir ${count} do cardápio? Isso não pode ser desfeito.`))
                apply(
                  products.filter((product) => !chosen.has(product.id)),
                  `${done('excluído')}.`
                );
            }}
          >
            Excluir
          </button>
        </div>
      )}

      <div className="menu-mass-table" role="table" aria-label="Itens do cardápio">
        <div className="menu-mass-row is-head" role="row">
          <span role="columnheader">
            <input
              type="checkbox"
              checked={allChecked}
              aria-label="Marcar todos os itens do filtro"
              onChange={() => setSelected(allChecked ? new Set() : new Set(visible.map((product) => product.id)))}
            />
          </span>
          <span role="columnheader">Item</span>
          <span role="columnheader">Preço</span>
          <span role="columnheader">Situação</span>
          <span role="columnheader">Cadastro</span>
          <span role="columnheader">
            <span className="sr-only">Editar</span>
          </span>
        </div>
        {visible.map((product) => {
          const problems = menuProblems(product);
          const state = status(product);
          return (
            <div
              className={`menu-mass-row${selected.has(product.id) ? ' is-selected' : ''}`}
              role="row"
              key={product.id}
            >
              <span role="cell">
                <input
                  type="checkbox"
                  checked={selected.has(product.id)}
                  aria-label={`Marcar ${product.name}`}
                  onChange={() =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (next.has(product.id)) next.delete(product.id);
                      else next.add(product.id);
                      return next;
                    })
                  }
                />
              </span>
              <span role="cell" className="menu-mass-item">
                <span className="menu-mass-thumb">
                  {product.image ? (
                    <img src={product.image} alt="" />
                  ) : (
                    <ProductArt category={product.category} name={product.name} />
                  )}
                </span>
                <span>
                  <strong>{product.name}</strong>
                  <small>
                    {product.category}
                    {product.schedule ? ` · ${scheduleText(product.schedule)}` : ''}
                  </small>
                </span>
              </span>
              <span role="cell">
                <PriceInput
                  key={product.price}
                  product={product}
                  onCommit={(price) =>
                    onChange(
                      products.map((item) => (item.id === product.id ? { ...item, price } : item)),
                      `Preço de ${product.name}: ${money(price)}.`
                    )
                  }
                />
              </span>
              <span role="cell">
                <em className={`menu-status is-${state}`}>{STATUS_LABEL[state]}</em>
              </span>
              <span role="cell" className="menu-mass-problems">
                {problems.length ? (
                  problems.map((item) => (
                    <em key={item} className="menu-problem">
                      {PROBLEM_LABEL[item]}
                    </em>
                  ))
                ) : (
                  <em className="menu-problem is-ok">Completo</em>
                )}
              </span>
              <span role="cell">
                <button type="button" className="menu-mass-edit" onClick={() => onEdit(product)}>
                  Editar
                </button>
              </span>
            </div>
          );
        })}
        {!visible.length && <p className="menu-mass-empty ui-empty">Nenhum item com esses filtros.</p>}
      </div>
      <p className="menu-mass-total">
        {plural(visible.length, 'item', 'itens')} {visible.length !== products.length ? `de ${products.length}` : ''}
      </p>
    </section>
  );
}
