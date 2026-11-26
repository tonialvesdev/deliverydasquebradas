import { useState } from 'react';
import type { ProductPizza } from '../../types';
import { parsePriceInput } from '../../utils/money';
import { MAX_PIZZA_SIZES, PIZZA_LISTS, type PizzaListKey } from '../../utils/pizza';
import { newId } from './menuEditor';

/** Pizza como o formulário edita: preços em texto ("49,90"), convertidos ao salvar. */
export type DraftPizza = {
  sizes: { id: string; name: string; price: string; maxFlavors: number }[];
  lists: Record<PizzaListKey, { min: number; max: number; items: { id: string; name: string; price: string }[] }>;
  /** "Esta pizza tem borda?": com Sim, o cliente sempre responde (sem borda ou uma delas). */
  hasCrust: boolean;
};

const priceText = (value: number) => (value ? value.toFixed(2).replace('.', ',') : '');
const blankSize = (maxFlavors = 2) => ({ id: newId(), name: '', price: '', maxFlavors });
const blankItem = () => ({ id: newId(), name: '', price: '' });

/** Pizza salva → formulário. `copy`: pizza nova a partir de outra (ids novos e tamanhos sem preço). */
export function toDraftPizza(pizza: ProductPizza | undefined, copy = false): DraftPizza {
  const lists = Object.fromEntries(
    PIZZA_LISTS.map((list) => {
      const saved = pizza?.[list.key];
      return [
        list.key,
        {
          // Borda vem obrigatória por padrão.
          min: saved?.min ?? (list.key === 'crusts' ? 1 : 0),
          max: saved?.max ?? (list.key === 'extras' ? 3 : 1),
          items: (saved?.items ?? []).map((item) => ({
            id: copy ? newId() : item.id,
            name: item.name,
            price: priceText(item.price)
          }))
        }
      ];
    })
  ) as DraftPizza['lists'];
  return {
    sizes: pizza?.sizes.length
      ? pizza.sizes.map((size) => ({
          id: copy ? newId() : size.id,
          name: size.name,
          price: copy ? '' : priceText(size.price),
          maxFlavors: size.maxFlavors
        }))
      : [blankSize()],
    lists,
    hasCrust: Boolean(pizza?.crusts?.items.length)
  };
}

/** Formulário → pizza, ou o problema para mostrar ao lojista. */
export function fromDraftPizza(draft: DraftPizza): { pizza: ProductPizza } | { error: string } {
  const sizes: ProductPizza['sizes'] = [];
  for (const size of draft.sizes) {
    const name = size.name.trim();
    if (!name && !size.price.trim()) continue;
    if (!name) return { error: 'Escreva o tamanho (ex.: 35 cm) em cada linha de tamanho.' };
    const price = parsePriceInput(size.price);
    if (!Number.isFinite(price) || price <= 0) return { error: `Coloque o preço da pizza no tamanho ${name}.` };
    if (sizes.some((item) => item.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR')))
      return { error: `O tamanho ${name} está repetido.` };
    sizes.push({ id: size.id, name, price, maxFlavors: size.maxFlavors });
  }
  if (!sizes.length) return { error: 'Cadastre pelo menos um tamanho com o preço (ex.: 35 cm, R$ 49,90).' };
  const pizza: ProductPizza = { sizes };
  for (const list of PIZZA_LISTS) {
    if (list.key === 'crusts' && !draft.hasCrust) continue;
    const draftList = draft.lists[list.key];
    const items = [];
    for (const item of draftList.items) {
      const name = item.name.trim();
      if (!name && !item.price.trim()) continue;
      if (!name) return { error: `Escreva o nome de cada ${list.item} (ou apague a linha).` };
      const price = item.price.trim() ? parsePriceInput(item.price) : 0;
      if (!Number.isFinite(price) || price < 0) return { error: `Confira o preço de "${name}".` };
      items.push({ id: item.id, name, price });
    }
    if (list.key === 'crusts') {
      if (!items.length) return { error: 'Cadastre as bordas (ou marque que esta pizza não tem borda).' };
      // Uma borda por pizza, sempre perguntada.
      pizza.crusts = { min: draftList.min > 0 ? 1 : 0, max: 1, items };
      continue;
    }
    if (!items.length) continue;
    const max = Math.max(1, Math.min(draftList.max, items.length));
    pizza[list.key] = { min: Math.min(draftList.min, max), max, items };
  }
  return { pizza };
}

const digits = (value: string, fallback: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number(value.replace(/\D/g, '')) || fallback));

/** Tamanhos com preço (obrigatório), depois bordas, complementos e adicionais, um por um. */
export function PizzaEditor({ value, onChange }: { value: DraftPizza; onChange: (value: DraftPizza) => void }) {
  /** Linha recém-criada (Enter ou "+"): o cursor vai direto para o nome dela. */
  const [focusId, setFocusId] = useState<string | null>(null);
  const focusRef = (id: string) => (element: HTMLInputElement | null) => {
    if (element && focusId === id) {
      element.focus();
      setFocusId(null);
    }
  };

  const setSize = (id: string, change: Partial<DraftPizza['sizes'][number]>) =>
    onChange({ ...value, sizes: value.sizes.map((size) => (size.id === id ? { ...size, ...change } : size)) });
  const addSize = () => {
    if (value.sizes.length >= MAX_PIZZA_SIZES) return;
    const created = blankSize();
    setFocusId(created.id);
    onChange({ ...value, sizes: [...value.sizes, created] });
  };

  const setList = (key: PizzaListKey, change: Partial<DraftPizza['lists'][PizzaListKey]>) =>
    onChange({ ...value, lists: { ...value.lists, [key]: { ...value.lists[key], ...change } } });
  const setItem = (key: PizzaListKey, id: string, change: { name?: string; price?: string }) =>
    setList(key, {
      items: value.lists[key].items.map((item) => (item.id === id ? { ...item, ...change } : item))
    });
  const addItem = (key: PizzaListKey) => {
    const created = blankItem();
    setFocusId(created.id);
    setList(key, { items: [...value.lists[key].items, created] });
  };
  const onEnter = (action: () => void) => (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    action();
  };

  return (
    <div className="pizza-editor">
      <section className="pizza-block" aria-label="Tamanhos">
        <header>
          <strong>Tamanhos</strong>
          <small>Obrigatório: pelo menos um, com o preço.</small>
        </header>
        {value.sizes.map((size) => (
          <div key={size.id} className="pizza-row is-size">
            <input
              ref={focusRef(size.id)}
              value={size.name}
              maxLength={40}
              placeholder="Ex.: 35 cm"
              aria-label="Tamanho"
              onChange={(event) => setSize(size.id, { name: event.target.value })}
              onKeyDown={onEnter(addSize)}
            />
            <span className="pizza-money">
              R$
              <input
                inputMode="decimal"
                value={size.price}
                placeholder="0,00"
                aria-label={`Preço no tamanho ${size.name || 'novo'}`}
                onChange={(event) => setSize(size.id, { price: event.target.value })}
                onKeyDown={onEnter(addSize)}
              />
            </span>
            <label className="pizza-flavors">
              <select
                value={size.maxFlavors}
                aria-label={`Sabores no tamanho ${size.name || 'novo'}`}
                onChange={(event) => setSize(size.id, { maxFlavors: Number(event.target.value) })}
              >
                <option value={1}>1 sabor</option>
                <option value={2}>até 2 sabores</option>
                <option value={3}>até 3 sabores</option>
                <option value={4}>até 4 sabores</option>
              </select>
            </label>
            <button
              type="button"
              className="pizza-row-remove"
              aria-label={`Apagar o tamanho ${size.name || 'sem nome'}`}
              disabled={value.sizes.length === 1}
              onClick={() => onChange({ ...value, sizes: value.sizes.filter((item) => item.id !== size.id) })}
            >
              ×
            </button>
          </div>
        ))}
        {value.sizes.length < MAX_PIZZA_SIZES && (
          <button type="button" className="pizza-row-add" onClick={addSize}>
            + Tamanho
          </button>
        )}
      </section>

      {PIZZA_LISTS.map((list) => {
        const current = value.lists[list.key];
        const isCrust = list.key === 'crusts';
        return (
          <section key={list.key} className="pizza-block" aria-label={list.plural}>
            <header>
              <strong>{isCrust ? 'Esta pizza tem borda?' : list.plural}</strong>
              {isCrust && (
                <span className="pizza-yes-no" role="radiogroup" aria-label="Esta pizza tem borda?">
                  <label className={value.hasCrust ? 'is-on' : ''}>
                    <input
                      type="radio"
                      checked={value.hasCrust}
                      onChange={() => {
                        if (current.items.length) return onChange({ ...value, hasCrust: true });
                        const created = blankItem();
                        setFocusId(created.id);
                        onChange({
                          ...value,
                          hasCrust: true,
                          lists: { ...value.lists, crusts: { ...current, items: [created] } }
                        });
                      }}
                    />
                    Sim
                  </label>
                  <label className={!value.hasCrust ? 'is-on' : ''}>
                    <input
                      type="radio"
                      checked={!value.hasCrust}
                      onChange={() => onChange({ ...value, hasCrust: false })}
                    />
                    Não
                  </label>
                </span>
              )}
              {!isCrust && current.items.length > 0 && (
                <span className="pizza-limits">
                  <label>
                    mín.
                    <input
                      inputMode="numeric"
                      value={String(current.min)}
                      aria-label={`Mínimo de ${list.plural.toLowerCase()}`}
                      onChange={(event) => {
                        const min = digits(event.target.value, 0, 0, 20);
                        setList(list.key, { min, max: Math.max(current.max, min, 1) });
                      }}
                    />
                  </label>
                  <label>
                    máx.
                    <input
                      inputMode="numeric"
                      value={String(current.max)}
                      aria-label={`Máximo de ${list.plural.toLowerCase()}`}
                      onChange={(event) => {
                        const max = digits(event.target.value, 1, 1, 20);
                        setList(list.key, { max, min: Math.min(current.min, max) });
                      }}
                    />
                  </label>
                  <small>{current.min === 0 ? 'opcional' : 'obrigatório'}</small>
                </span>
              )}
            </header>
            {isCrust && value.hasCrust && (
              <label className="pizza-required">
                <input
                  type="checkbox"
                  checked={current.min > 0}
                  onChange={(event) => setList('crusts', { min: event.target.checked ? 1 : 0 })}
                />
                <span>
                  <strong>Cliente precisa escolher a borda</strong>
                  <small>
                    {current.min > 0
                      ? 'Ele responde "Sem borda" ou uma destas. Pedindo 2 ou mais, responde para cada pizza.'
                      : 'Desligado: a borda é opcional e o cliente pode pular a pergunta.'}
                  </small>
                </span>
              </label>
            )}
            {(!isCrust || value.hasCrust) &&
              current.items.map((item) => (
                <div key={item.id} className="pizza-row">
                  <input
                    ref={focusRef(item.id)}
                    value={item.name}
                    maxLength={80}
                    placeholder={list.example}
                    aria-label={`Nome ${list.key === 'crusts' ? 'da borda' : `do ${list.item}`}`}
                    onChange={(event) => setItem(list.key, item.id, { name: event.target.value })}
                    onKeyDown={onEnter(() => addItem(list.key))}
                  />
                  <span className="pizza-money">
                    R$
                    <input
                      inputMode="decimal"
                      value={item.price}
                      placeholder="0,00"
                      aria-label={`Preço de ${item.name || list.item}`}
                      onChange={(event) => setItem(list.key, item.id, { price: event.target.value })}
                      onKeyDown={onEnter(() => addItem(list.key))}
                    />
                  </span>
                  <button
                    type="button"
                    className="pizza-row-remove"
                    aria-label={`Apagar ${item.name || list.item}`}
                    onClick={() => setList(list.key, { items: current.items.filter((other) => other.id !== item.id) })}
                  >
                    ×
                  </button>
                </div>
              ))}
            {(!isCrust || value.hasCrust) && (
              <button type="button" className="pizza-row-add" onClick={() => addItem(list.key)}>
                + {list.item[0].toUpperCase() + list.item.slice(1)}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
