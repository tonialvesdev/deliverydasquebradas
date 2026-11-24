import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import type { OptionLibraryGroup } from '../../types';
import { parsePriceInput } from '../../utils/money';
import { libraryUsage, MAX_LIBRARY_SIZES } from '../../utils/optionLibrary';
import { newId } from './menuEditor';

/** Lista como a tela edita: preços em texto ("4,50"), por coluna de tamanho. */
type DraftItem = { id: string; name: string; price: string; prices: Record<string, string>; available: boolean };
type DraftList = { id: string; name: string; sizes: string[]; options: DraftItem[] };

const money = (value: number) => value.toFixed(2).replace('.', ',');
const parse = parsePriceInput;
const item = (name = ''): DraftItem => ({ id: newId(), name, price: '', prices: {}, available: true });

const toDraft = (library: OptionLibraryGroup[]): DraftList[] =>
  library.map((group) => ({
    id: group.id,
    name: group.name,
    sizes: group.sizes ?? [],
    options: group.options.map((option) => ({
      id: option.id,
      name: option.name,
      price: money(option.price),
      prices: Object.fromEntries(Object.entries(option.prices ?? {}).map(([size, value]) => [size, money(value)])),
      available: option.available !== false
    }))
  }));

function fromDraft(lists: DraftList[]): { library: OptionLibraryGroup[] } | { error: string } {
  const library: OptionLibraryGroup[] = [];
  for (const list of lists) {
    const options = list.options.filter((option) => option.name.trim());
    if (!list.name.trim() && !options.length) continue;
    if (!list.name.trim()) return { error: 'Dê um nome a cada lista (ex.: Sabores de pizza).' };
    if (!options.length) return { error: `Cadastre pelo menos uma opção em "${list.name}".` };
    const sizes = [...new Set(list.sizes.map((size) => size.trim()).filter(Boolean))];
    const values = options.flatMap((option) => [option.price, ...sizes.map((size) => option.prices[size] ?? '')]);
    if (values.some((value) => !Number.isFinite(parse(value)) || parse(value) < 0))
      return { error: `Revise os preços de "${list.name}".` };
    library.push({
      id: list.id,
      name: list.name.trim(),
      ...(sizes.length ? { sizes } : {}),
      options: options.map((option) => {
        const prices = Object.fromEntries(
          sizes.filter((size) => (option.prices[size] ?? '').trim()).map((size) => [size, parse(option.prices[size])])
        );
        return {
          id: option.id,
          name: option.name.trim(),
          // Sem preço único, vale o da primeira coluna (é o que aparece em quem não escolheu coluna).
          price: option.price.trim() ? parse(option.price) : (prices[sizes[0]] ?? 0),
          ...(Object.keys(prices).length ? { prices } : {}),
          ...(option.available ? {} : { available: false })
        };
      })
    });
  }
  return { library };
}

type Props = {
  library: OptionLibraryGroup[];
  products: MenuCatalogProduct[];
  onSave: (library: OptionLibraryGroup[]) => void;
  onClose: () => void;
};

/**
 * Biblioteca de complementos: listas usadas em vários produtos ("Sabores de pizza", "Bordas", "Complementos do
 * açaí"). Cada lista pode ter colunas de preço por tamanho (Broto, Média, Grande). Mudar, pausar ou excluir uma
 * opção aqui muda em todos os produtos ligados à lista.
 */
export function OptionLibraryDialog({ library, products, onSave, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [lists, setLists] = useState(() => toDraft(library));
  const [openId, setOpenId] = useState<string | null>(library[0]?.id ?? null);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const update = (id: string, change: (list: DraftList) => DraftList) =>
    setLists((current) => current.map((list) => (list.id === id ? change(list) : list)));
  const updateItem = (listId: string, itemId: string, changes: Partial<DraftItem>) =>
    update(listId, (list) => ({
      ...list,
      options: list.options.map((option) => (option.id === itemId ? { ...option, ...changes } : option))
    }));

  const remove = (list: DraftList) => {
    const used = libraryUsage(products, list.id);
    if (
      used.length &&
      !window.confirm(
        `"${list.name}" é usada em ${used.length} ${used.length === 1 ? 'produto' : 'produtos'} (${used
          .slice(0, 3)
          .map((product) => product.name)
          .join(
            ', '
          )}${used.length > 3 ? '…' : ''}). Excluir? Esses produtos ficam com as opções de agora, para editar à mão.`
      )
    )
      return;
    setLists((current) => current.filter((candidate) => candidate.id !== list.id));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = fromDraft(lists);
    if ('error' in parsed) return setError(parsed.error);
    onSave(parsed.library);
  };

  return (
    <dialog
      ref={dialogRef}
      className="menu-dialog menu-library-dialog"
      aria-labelledby="menu-library-title"
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <header>
          <h2 id="menu-library-title">Biblioteca de complementos</h2>
          <button type="button" aria-label="Fechar" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="menu-dialog-body">
          <p className="menu-library-intro">
            Cadastre uma vez e use em vários produtos: sabores de pizza, bordas, complementos do açaí, peças do japonês.
            Pausar ou mudar o preço aqui muda em todos os produtos ligados à lista. As colunas de preço servem para
            tamanhos (Broto, Média, Grande): cada produto escolhe a coluna que usa.
          </p>
          {lists.map((list) => {
            const open = openId === list.id;
            const used = libraryUsage(products, list.id).length;
            return (
              <section key={list.id} className={`menu-library-list${open ? ' is-open' : ''}`}>
                <button type="button" className="menu-library-toggle" onClick={() => setOpenId(open ? null : list.id)}>
                  <strong>{list.name || 'Lista sem nome'}</strong>
                  <small>
                    {list.options.filter((option) => option.name.trim()).length} opções
                    {list.sizes.length ? ` · ${list.sizes.join(', ')}` : ''} · usada em {used}{' '}
                    {used === 1 ? 'produto' : 'produtos'}
                  </small>
                </button>
                {open && (
                  <div className="menu-library-editor">
                    <div className="menu-library-head">
                      <label className="menu-dialog-field">
                        <span>Nome da lista</span>
                        <input
                          value={list.name}
                          maxLength={60}
                          placeholder="Ex.: Sabores de pizza"
                          onChange={(event) => update(list.id, (current) => ({ ...current, name: event.target.value }))}
                        />
                      </label>
                      <button type="button" className="menu-option-remove" onClick={() => remove(list)}>
                        Excluir lista
                      </button>
                    </div>
                    <div className="menu-library-sizes">
                      <span>Colunas de preço</span>
                      {list.sizes.map((size, index) => (
                        <span key={index} className="menu-library-size">
                          <input
                            value={size}
                            maxLength={30}
                            aria-label="Nome da coluna"
                            onChange={(event) =>
                              update(list.id, (current) => {
                                const sizes = [...current.sizes];
                                const previous = sizes[index];
                                sizes[index] = event.target.value;
                                // Renomear a coluna leva os preços junto.
                                const options = current.options.map((option) => {
                                  const { [previous]: value, ...rest } = option.prices;
                                  return {
                                    ...option,
                                    prices: value === undefined ? rest : { ...rest, [event.target.value]: value }
                                  };
                                });
                                return { ...current, sizes, options };
                              })
                            }
                          />
                          <button
                            type="button"
                            aria-label={`Remover a coluna ${size}`}
                            onClick={() =>
                              update(list.id, (current) => ({
                                ...current,
                                sizes: current.sizes.filter((_, position) => position !== index)
                              }))
                            }
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      {list.sizes.length < MAX_LIBRARY_SIZES && (
                        <button
                          type="button"
                          className="menu-option-add"
                          onClick={() =>
                            update(list.id, (current) => ({
                              ...current,
                              sizes: [
                                ...current.sizes,
                                current.sizes.length ? `Coluna ${current.sizes.length + 1}` : 'Grande'
                              ]
                            }))
                          }
                        >
                          + Coluna
                        </button>
                      )}
                    </div>
                    <div
                      className="menu-library-table"
                      role="table"
                      aria-label={`Opções de ${list.name}`}
                      style={{ '--library-cols': `repeat(${Math.max(1, list.sizes.length)}, 78px)` } as CSSProperties}
                    >
                      <div className="menu-library-row is-head" role="row">
                        <span role="columnheader">Opção</span>
                        {list.sizes.length ? (
                          list.sizes.map((size, index) => (
                            <span role="columnheader" key={index}>
                              {size || '—'}
                            </span>
                          ))
                        ) : (
                          <span role="columnheader">Preço</span>
                        )}
                        <span role="columnheader">Ativa</span>
                        <span />
                      </div>
                      {list.options.map((option) => (
                        <div key={option.id} className="menu-library-row" role="row">
                          <input
                            value={option.name}
                            maxLength={80}
                            placeholder="Ex.: Calabresa"
                            aria-label="Nome da opção"
                            onChange={(event) => updateItem(list.id, option.id, { name: event.target.value })}
                          />
                          {list.sizes.length ? (
                            list.sizes.map((size, index) => (
                              <input
                                key={index}
                                inputMode="decimal"
                                placeholder="0,00"
                                aria-label={`Preço ${size}`}
                                value={option.prices[size] ?? ''}
                                onChange={(event) =>
                                  updateItem(list.id, option.id, {
                                    prices: { ...option.prices, [size]: event.target.value }
                                  })
                                }
                              />
                            ))
                          ) : (
                            <input
                              inputMode="decimal"
                              placeholder="0,00"
                              aria-label="Preço"
                              value={option.price}
                              onChange={(event) => updateItem(list.id, option.id, { price: event.target.value })}
                            />
                          )}
                          <input
                            type="checkbox"
                            checked={option.available}
                            aria-label="Disponível"
                            title="Disponível (desmarque quando acabar: some de todos os produtos)"
                            onChange={(event) => updateItem(list.id, option.id, { available: event.target.checked })}
                          />
                          <button
                            type="button"
                            aria-label={`Remover ${option.name || 'opção'}`}
                            onClick={() =>
                              update(list.id, (current) => ({
                                ...current,
                                options: current.options.filter((candidate) => candidate.id !== option.id)
                              }))
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="menu-option-add"
                      onClick={() =>
                        update(list.id, (current) => ({ ...current, options: [...current.options, item()] }))
                      }
                    >
                      + Opção
                    </button>
                  </div>
                )}
              </section>
            );
          })}
          <button
            type="button"
            className="menu-library-new"
            onClick={() => {
              const list: DraftList = { id: newId(), name: '', sizes: [], options: [item(), item()] };
              setLists((current) => [...current, list]);
              setOpenId(list.id);
            }}
          >
            + Nova lista
          </button>
          {error && (
            <p className="menu-dialog-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="is-primary">
            Salvar biblioteca
          </button>
        </footer>
      </form>
    </dialog>
  );
}
