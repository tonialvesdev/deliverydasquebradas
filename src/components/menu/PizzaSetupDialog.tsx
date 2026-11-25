import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import type { OptionLibraryGroup, PizzaConfig, PizzaExtraList, PizzaSize } from '../../types';
import { parsePriceInput } from '../../utils/money';
import { crustLists, flavorLists, MAX_PIZZA_SIZES, notASize, pizzaFromLibrary, sizeDefaults } from '../../utils/pizza';
import { newId } from './menuEditor';

/** Sabor vindo da biblioteca: vira item da categoria ao salvar. */
export type ImportedFlavor = { name: string; sizePrices: Record<string, number>; soldOut: boolean };

type Props = {
  categoryName: string;
  config: PizzaConfig;
  library: OptionLibraryGroup[];
  /** Todos os produtos (para achar as pizzas antigas que usam a lista da biblioteca). */
  products: MenuCatalogProduct[];
  /** Quantos sabores a categoria já tem (para avisar antes de tirar um tamanho). */
  flavorCount: number;
  onSave: (config: PizzaConfig, imported?: { flavors: ImportedFlavor[]; pause: string[] }) => void;
  onClose: () => void;
};

type Step = 'sizes' | 'crusts' | 'doughs' | 'extras';
const STEPS: { id: Step; label: string }[] = [
  { id: 'sizes', label: 'Tamanhos' },
  { id: 'crusts', label: 'Bordas' },
  { id: 'doughs', label: 'Massas' },
  { id: 'extras', label: 'Adicionais' }
];

type DraftSize = { id: string; name: string; slices: string; maxFlavors: number; pricing: PizzaSize['pricing'] };
type DraftPrice = { on: boolean; value: string };
type DraftItem = { id: string; name: string; prices: Record<string, DraftPrice>; soldOut: boolean };
type DraftList = { enabled: boolean; min: number; max: number; items: DraftItem[] };

const priceText = (value: number) => value.toFixed(2).replace('.', ',');

const toDraftList = (list: PizzaExtraList | undefined, sizes: { id: string }[]): DraftList => ({
  enabled: Boolean(list?.items.length),
  min: list?.min ?? 0,
  max: list?.max ?? 1,
  items: (list?.items ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    soldOut: Boolean(item.soldOut),
    prices: Object.fromEntries(
      sizes.map((size) => [
        size.id,
        item.prices[size.id] !== undefined
          ? { on: true, value: priceText(item.prices[size.id]) }
          : { on: false, value: '' }
      ])
    )
  }))
});

const LIST_TEXT: Record<Exclude<Step, 'sizes'>, { title: string; question: string; item: string; example: string }> = {
  crusts: { title: 'Bordas', question: 'As pizzas têm borda recheada?', item: 'borda', example: 'Ex.: Catupiry' },
  doughs: { title: 'Massas', question: 'O cliente escolhe a massa?', item: 'massa', example: 'Ex.: Massa integral' },
  extras: {
    title: 'Adicionais',
    question: 'Tem adicionais para a pizza?',
    item: 'adicional',
    example: 'Ex.: Bacon extra'
  }
};

/**
 * Montar a pizza da categoria (como no Anota AI): tamanhos com fatias e quantos sabores, depois bordas,
 * massas e adicionais com um preço para cada tamanho. Vale para todos os sabores da categoria.
 */
export function PizzaSetupDialog({ categoryName, config, library, products, flavorCount, onSave, onClose }: Props) {
  const [step, setStep] = useState<Step>('sizes');
  const [sizes, setSizes] = useState<DraftSize[]>(() =>
    config.sizes.map((size) => ({
      id: size.id,
      name: size.name,
      slices: size.slices ? String(size.slices) : '',
      maxFlavors: size.maxFlavors,
      pricing: size.pricing
    }))
  );
  const [lists, setLists] = useState<Record<Exclude<Step, 'sizes'>, DraftList>>(() => ({
    crusts: toDraftList(config.crusts, config.sizes),
    doughs: toDraftList(config.doughs, config.sizes),
    extras: { ...toDraftList(config.extras, config.sizes), max: config.extras?.max ?? 3 }
  }));
  const [imported, setImported] = useState<{ flavors: ImportedFlavor[]; pause: string[]; source: string } | null>(null);
  const [message, setMessage] = useState('');

  // Fechar com Esc pergunta antes de jogar fora o que foi mudado.
  const initial = useRef(JSON.stringify({ sizes, lists }));
  const close = () => {
    const changed = imported || JSON.stringify({ sizes, lists }) !== initial.current;
    if (!changed || window.confirm('Sair sem salvar a montagem da pizza?')) onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const setSize = (id: string, change: Partial<DraftSize>) =>
    setSizes((current) => current.map((size) => (size.id === id ? { ...size, ...change } : size)));
  const addSize = () =>
    setSizes((current) => [
      ...current,
      { id: newId(), name: '', slices: '8', maxFlavors: 2, pricing: current[0]?.pricing ?? 'highest' }
    ]);
  const removeSize = (id: string) => {
    if (
      flavorCount > 0 &&
      !window.confirm('Os sabores desta categoria deixam de ter este tamanho. Remover o tamanho mesmo assim?')
    )
      return;
    setSizes((current) => current.filter((size) => size.id !== id));
  };

  const setList = (key: Exclude<Step, 'sizes'>, change: Partial<DraftList>) =>
    setLists((current) => ({ ...current, [key]: { ...current[key], ...change } }));
  const setItem = (key: Exclude<Step, 'sizes'>, id: string, change: Partial<DraftItem>) =>
    setLists((current) => ({
      ...current,
      [key]: {
        ...current[key],
        items: current[key].items.map((item) => (item.id === id ? { ...item, ...change } : item))
      }
    }));
  const addItem = (key: Exclude<Step, 'sizes'>) =>
    setLists((current) => ({
      ...current,
      [key]: {
        ...current[key],
        enabled: true,
        items: [
          ...current[key].items,
          {
            id: newId(),
            name: '',
            soldOut: false,
            prices: Object.fromEntries(sizes.map((size) => [size.id, { on: true, value: '' }]))
          }
        ]
      }
    }));

  /** Monta a configuração e confere o que falta, levando até a etapa com problema. */
  const build = (): PizzaConfig | null => {
    const named = sizes.map((size) => ({ ...size, name: size.name.trim() }));
    if (!named.length) return fail('sizes', 'Cadastre pelo menos um tamanho.');
    if (named.some((size) => !size.name)) return fail('sizes', 'Dê um nome a cada tamanho (ex.: Grande).');
    const names = named.map((size) => size.name.toLocaleLowerCase('pt-BR'));
    if (new Set(names).size !== names.length) return fail('sizes', 'Há dois tamanhos com o mesmo nome.');
    const result: PizzaConfig = {
      sizes: named.map((size) => {
        const slices = Math.floor(Number(size.slices));
        return {
          id: size.id,
          name: size.name,
          ...(slices > 0 ? { slices: Math.min(slices, 32) } : {}),
          maxFlavors: size.maxFlavors,
          pricing: size.pricing
        };
      })
    };
    for (const key of ['crusts', 'doughs', 'extras'] as const) {
      const list = lists[key];
      if (!list.enabled) continue;
      const items = [];
      for (const item of list.items) {
        const name = item.name.trim();
        if (!name) return fail(key, `Dê um nome a cada ${LIST_TEXT[key].item} (ou remova a linha vazia).`);
        const prices: Record<string, number> = {};
        for (const size of named) {
          const cell = item.prices[size.id];
          if (!cell?.on) continue;
          const price = cell.value.trim() ? parsePriceInput(cell.value) : 0;
          if (!Number.isFinite(price) || price < 0)
            return fail(key, `Confira o preço de "${name}" no tamanho ${size.name}.`);
          prices[size.id] = price;
        }
        if (!Object.keys(prices).length)
          return fail(key, `Marque pelo menos um tamanho para "${name}" (ou remova a linha).`);
        items.push({ id: item.id, name, prices, ...(item.soldOut ? { soldOut: true } : {}) });
      }
      if (!items.length) continue;
      const max = key === 'extras' ? Math.max(1, Math.min(list.max, items.length)) : 1;
      result[key] = { min: Math.min(list.min, max), max, items };
    }
    return result;
  };
  const fail = (at: Step, text: string) => {
    setStep(at);
    setMessage(text);
    return null;
  };

  const save = () => {
    const built = build();
    if (!built) return;
    onSave(built, imported ? { flavors: imported.flavors, pause: imported.pause } : undefined);
  };

  const stepIndex = STEPS.findIndex((item) => item.id === step);

  return createPortal(
    <div className="menu-product-modal" role="presentation">
      <section
        className="menu-product-form-panel is-modal pizza-setup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pizza-setup-title"
      >
        <header>
          <div>
            <span>Categoria de pizza</span>
            <h2 id="pizza-setup-title">Montar a pizza de {categoryName}</h2>
          </div>
          <button type="button" aria-label="Fechar" onClick={close}>
            ×
          </button>
        </header>
        <nav className="menu-product-tabs pizza-steps" role="tablist" aria-label="Etapas da pizza">
          {STEPS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={step === item.id}
              className={step === item.id ? 'is-active' : ''}
              onClick={() => {
                setStep(item.id);
                setMessage('');
              }}
            >
              <b>{index + 1}</b> {item.label}
            </button>
          ))}
        </nav>
        <div className="menu-product-tab pizza-setup-body">
          {step === 'sizes' && (
            <>
              <LibraryImport
                library={library}
                products={products}
                categoryName={categoryName}
                current={imported?.source}
                currentSizes={sizes.map((size) => ({
                  id: size.id,
                  name: size.name.trim(),
                  maxFlavors: size.maxFlavors,
                  pricing: size.pricing,
                  ...(Number(size.slices) > 0 ? { slices: Number(size.slices) } : {})
                }))}
                onUse={(result) => {
                  setSizes(
                    result.config.sizes.map((size) => ({
                      id: size.id,
                      name: size.name,
                      slices: size.slices ? String(size.slices) : '',
                      maxFlavors: size.maxFlavors,
                      pricing: size.pricing
                    }))
                  );
                  if (result.config.crusts)
                    setLists((current) => ({
                      ...current,
                      crusts: toDraftList(result.config.crusts, result.config.sizes)
                    }));
                  setImported({ flavors: result.flavors, pause: result.pause, source: result.source });
                  setMessage(
                    `${result.flavors.length} sabores de "${result.source}" entram na categoria quando você salvar. Confira os tamanhos.`
                  );
                }}
              />
              <p className="pizza-setup-intro">
                Cada tamanho diz quantas fatias tem e quantos sabores o cliente pode escolher. O preço de cada sabor por
                tamanho você coloca no próprio sabor.
              </p>
              <ol className="pizza-size-list">
                {sizes.map((size) => (
                  <li key={size.id} className="pizza-size-row">
                    <label className="pizza-field is-name">
                      Nome do tamanho
                      <input
                        value={size.name}
                        maxLength={40}
                        placeholder="Ex.: Grande"
                        onChange={(event) => setSize(size.id, { name: event.target.value })}
                        onBlur={() => {
                          // Tamanho novo: sugere fatias e sabores pelo nome (Broto 4/1, Média 6/2…).
                          if (size.name.trim() && size.slices === '8' && size.maxFlavors === 2) {
                            const guess = sizeDefaults(size.name);
                            setSize(size.id, { slices: String(guess.slices), maxFlavors: guess.maxFlavors });
                          }
                        }}
                      />
                    </label>
                    <label className="pizza-field is-small">
                      Fatias
                      <input
                        inputMode="numeric"
                        value={size.slices}
                        maxLength={2}
                        onChange={(event) => setSize(size.id, { slices: event.target.value.replace(/\D/g, '') })}
                      />
                    </label>
                    <div className="pizza-field is-counter">
                      <span>Até quantos sabores</span>
                      <span className="pizza-counter">
                        <button
                          type="button"
                          aria-label="Menos sabores"
                          disabled={size.maxFlavors <= 1}
                          onClick={() => setSize(size.id, { maxFlavors: size.maxFlavors - 1 })}
                        >
                          −
                        </button>
                        <output>{size.maxFlavors}</output>
                        <button
                          type="button"
                          aria-label="Mais sabores"
                          disabled={size.maxFlavors >= 4}
                          onClick={() => setSize(size.id, { maxFlavors: size.maxFlavors + 1 })}
                        >
                          +
                        </button>
                      </span>
                    </div>
                    {size.maxFlavors > 1 ? (
                      <label className="pizza-field is-pricing">
                        Com {size.maxFlavors === 2 ? '2 sabores' : 'vários sabores'}, cobrar
                        <select
                          value={size.pricing}
                          onChange={(event) =>
                            setSize(size.id, { pricing: event.target.value as PizzaSize['pricing'] })
                          }
                        >
                          <option value="highest">pelo sabor mais caro</option>
                          <option value="average">pela média dos sabores</option>
                        </select>
                      </label>
                    ) : (
                      <span className="pizza-field is-pricing pizza-one-flavor">Só um sabor</span>
                    )}
                    <button
                      type="button"
                      className="pizza-remove"
                      aria-label={`Remover o tamanho ${size.name || 'sem nome'}`}
                      onClick={() => removeSize(size.id)}
                    >
                      Remover
                    </button>
                  </li>
                ))}
              </ol>
              {sizes.length < MAX_PIZZA_SIZES && (
                <button type="button" className="pizza-add" onClick={addSize}>
                  + Adicionar tamanho
                </button>
              )}
            </>
          )}

          {step !== 'sizes' && (
            <ExtraListStep
              kind={step}
              list={lists[step]}
              sizes={sizes}
              onList={(change) => setList(step, change)}
              onItem={(id, change) => setItem(step, id, change)}
              onAdd={() => addItem(step)}
              onRemove={(id) => setList(step, { items: lists[step].items.filter((item) => item.id !== id) })}
            />
          )}
        </div>
        <footer className="menu-product-footer">
          {message ? (
            <p className="menu-dialog-error" role="status">
              {message}
            </p>
          ) : (
            <span />
          )}
          <div className="menu-form-actions">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={() => {
                setStep(STEPS[stepIndex - 1].id);
                setMessage('');
              }}
            >
              Anterior
            </button>
            {stepIndex < STEPS.length - 1 && (
              <button
                type="button"
                className="is-secondary"
                onClick={() => {
                  setStep(STEPS[stepIndex + 1].id);
                  setMessage('');
                }}
              >
                Próximo
              </button>
            )}
            <button type="button" className="is-primary" onClick={save}>
              Salvar pizza
            </button>
          </div>
        </footer>
      </section>
    </div>,
    document.body
  );
}

/** Bordas, massas ou adicionais: tem ou não, opcional ou obrigatório, e cada um com o preço por tamanho. */
function ExtraListStep({
  kind,
  list,
  sizes,
  onList,
  onItem,
  onAdd,
  onRemove
}: {
  kind: Exclude<Step, 'sizes'>;
  list: DraftList;
  sizes: DraftSize[];
  onList: (change: Partial<DraftList>) => void;
  onItem: (id: string, change: Partial<DraftItem>) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  const text = LIST_TEXT[kind];
  const multiple = kind === 'extras';
  return (
    <>
      <fieldset className="menu-choice-cards pizza-yes-no">
        <legend>{text.question}</legend>
        <label className={list.enabled ? 'active' : ''}>
          <input
            type="radio"
            checked={list.enabled}
            onChange={() => (list.items.length ? onList({ enabled: true }) : onAdd())}
          />
          <strong>Sim</strong>
        </label>
        <label className={!list.enabled ? 'active' : ''}>
          <input type="radio" checked={!list.enabled} onChange={() => onList({ enabled: false })} />
          <strong>Não</strong>
        </label>
      </fieldset>
      {list.enabled && (
        <>
          {!multiple && (
            <fieldset className="menu-choice-cards pizza-yes-no">
              <legend>O cliente (escolhe uma {text.item} por pizza)</legend>
              <label className={list.min === 0 ? 'active' : ''}>
                <input type="radio" checked={list.min === 0} onChange={() => onList({ min: 0 })} />
                <strong>Pode não escolher</strong>
                <small>Opcional</small>
              </label>
              <label className={list.min > 0 ? 'active' : ''}>
                <input type="radio" checked={list.min > 0} onChange={() => onList({ min: 1 })} />
                <strong>Precisa escolher</strong>
                <small>Obrigatório</small>
              </label>
            </fieldset>
          )}
          {multiple && (
            <div className="pizza-limits">
              <label className="pizza-field is-small">
                Escolher no mínimo
                <input
                  inputMode="numeric"
                  value={String(list.min)}
                  onChange={(event) => {
                    const min = Math.min(20, Number(event.target.value.replace(/\D/g, '')) || 0);
                    onList({ min, max: Math.max(list.max, min, 1) });
                  }}
                />
              </label>
              <label className="pizza-field is-small">
                No máximo
                <input
                  inputMode="numeric"
                  value={String(list.max)}
                  onChange={(event) => {
                    const max = Math.max(1, Math.min(20, Number(event.target.value.replace(/\D/g, '')) || 1));
                    onList({ max, min: Math.min(list.min, max) });
                  }}
                />
              </label>
              <small>
                {list.min === 0
                  ? `Opcional: até ${list.max} por pizza.`
                  : `Obrigatório: de ${list.min} a ${list.max} por pizza.`}
              </small>
            </div>
          )}
          <ul className="pizza-extra-list">
            {list.items.map((item) => (
              <li key={item.id} className="pizza-extra">
                <div className="pizza-extra-head">
                  <label className="pizza-field is-name">
                    Nome {kind === 'crusts' ? 'da borda' : kind === 'doughs' ? 'da massa' : 'do adicional'}
                    <input
                      value={item.name}
                      maxLength={80}
                      placeholder={text.example}
                      onChange={(event) => onItem(item.id, { name: event.target.value })}
                    />
                  </label>
                  <label className="pizza-soldout">
                    <input
                      type="checkbox"
                      checked={item.soldOut}
                      onChange={(event) => onItem(item.id, { soldOut: event.target.checked })}
                    />
                    Esgotado
                  </label>
                  <button type="button" className="pizza-remove" onClick={() => onRemove(item.id)}>
                    Remover
                  </button>
                </div>
                <div className="pizza-price-grid">
                  {sizes.map((size) => {
                    const cell = item.prices[size.id] ?? { on: false, value: '' };
                    return (
                      <label key={size.id} className={`pizza-price-cell${cell.on ? ' is-on' : ''}`}>
                        <span>
                          <input
                            type="checkbox"
                            checked={cell.on}
                            onChange={(event) =>
                              onItem(item.id, {
                                prices: { ...item.prices, [size.id]: { ...cell, on: event.target.checked } }
                              })
                            }
                          />
                          {size.name || 'Tamanho'}
                        </span>
                        <input
                          inputMode="decimal"
                          aria-label={`Preço de ${item.name || text.item} no tamanho ${size.name}`}
                          placeholder="0,00"
                          disabled={!cell.on}
                          value={cell.value}
                          onChange={(event) =>
                            onItem(item.id, {
                              prices: { ...item.prices, [size.id]: { on: true, value: event.target.value } }
                            })
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          <button type="button" className="pizza-add" onClick={onAdd}>
            + Adicionar {text.item}
          </button>
        </>
      )}
    </>
  );
}

/** "Usar os sabores que já estão na biblioteca": as colunas viram tamanhos e as opções viram sabores. */
function LibraryImport({
  library,
  products,
  categoryName,
  current,
  currentSizes,
  onUse
}: {
  library: OptionLibraryGroup[];
  products: MenuCatalogProduct[];
  categoryName: string;
  current?: string;
  /** Tamanhos já na tela: com o mesmo nome, o sabor que já existe não perde o preço. */
  currentSizes: PizzaSize[];
  onUse: (result: ReturnType<typeof pizzaFromLibrary> & { pause: string[]; source: string }) => void;
}) {
  const lists = flavorLists(library);
  const crusts = crustLists(library);
  const [listId, setListId] = useState(lists[0]?.id ?? '');
  const list = lists.find((item) => item.id === listId);
  const [columns, setColumns] = useState<string[]>(() => (lists[0]?.sizes ?? []).filter((size) => !notASize(size)));
  const [crustId, setCrustId] = useState(crusts[0]?.id ?? '');
  const [pauseOld, setPauseOld] = useState(true);
  if (!lists.length) return null;
  // Pizzas antigas montadas com essa lista (ex.: "Pizza Grande" com a coluna Grande). O combo usa outra coluna e fica.
  const old = list
    ? products.filter(
        (product) =>
          product.category !== categoryName &&
          product.available !== false &&
          product.optionGroups?.some(
            (group) => group.libraryId === list.id && group.librarySize && columns.includes(group.librarySize)
          )
      )
    : [];
  return (
    <section className="pizza-import" aria-label="Usar sabores da biblioteca">
      <div>
        <strong>Você já tem sabores cadastrados na Biblioteca</strong>
        <span>Use a lista pronta: os tamanhos e os preços vêm dela, e cada sabor vira um item desta categoria.</span>
      </div>
      <div className="pizza-import-fields">
        {lists.length > 1 && (
          <label className="pizza-field">
            Lista
            <select
              value={listId}
              onChange={(event) => {
                setListId(event.target.value);
                const next = lists.find((item) => item.id === event.target.value);
                setColumns((next?.sizes ?? []).filter((size) => !notASize(size)));
              }}
            >
              {lists.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.options.length} sabores)
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="pizza-import-columns">
          <legend>Tamanhos ({list?.name})</legend>
          {(list?.sizes ?? []).map((column) => (
            <label key={column}>
              <input
                type="checkbox"
                checked={columns.includes(column)}
                onChange={(event) =>
                  setColumns((currentColumns) =>
                    event.target.checked
                      ? (list?.sizes ?? []).filter((size) => size === column || currentColumns.includes(size))
                      : currentColumns.filter((size) => size !== column)
                  )
                }
              />
              {column}
            </label>
          ))}
        </fieldset>
        {crusts.length > 0 && (
          <label className="pizza-field">
            Bordas
            <select value={crustId} onChange={(event) => setCrustId(event.target.value)}>
              <option value="">Não usar</option>
              {crusts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {old.length > 0 && (
          <label className="pizza-import-pause">
            <input type="checkbox" checked={pauseOld} onChange={(event) => setPauseOld(event.target.checked)} />
            Pausar as pizzas antigas para não aparecerem duas vezes: {old.map((product) => product.name).join(', ')}
          </label>
        )}
      </div>
      <button
        type="button"
        className="pizza-import-use"
        disabled={!list || !columns.length}
        onClick={() =>
          list &&
          onUse({
            ...pizzaFromLibrary(
              list,
              columns,
              crusts.find((item) => item.id === crustId),
              newId,
              { sizes: currentSizes }
            ),
            pause: pauseOld ? old.map((product) => product.id) : [],
            source: list.name
          })
        }
      >
        {current === list?.name ? 'Usar de novo' : `Usar os ${list?.options.length ?? 0} sabores`}
      </button>
    </section>
  );
}
