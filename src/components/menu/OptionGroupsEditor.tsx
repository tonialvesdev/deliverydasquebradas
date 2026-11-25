import { useState } from 'react';
import type { OptionLibraryGroup, ProductOptionGroup } from '../../types';
import { parsePriceInput } from '../../utils/money';
import { libraryOptions } from '../../utils/optionLibrary';
import { groupHints, groupRule } from '../../utils/productOptions';

/** Grupo como o formulário edita: preços em texto ("4,50"), convertidos ao salvar. */
export type DraftOptionGroup = {
  id: string;
  name: string;
  min: number;
  max: number;
  pricing: ProductOptionGroup['pricing'];
  options: { id: string; name: string; price: string; available: boolean }[];
  section: string;
  repeat: boolean;
  maxEach: number;
  freeCount: number;
  extraPrice: string;
  showIf?: { groupId: string; optionIds: string[] };
  libraryId?: string;
  librarySize?: string;
};

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `opcao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const option = (name = '', price = '') => ({ id: newId(), name, price, available: true });
const money = (value: number) => value.toFixed(2).replace('.', ',');
const parseMoney = parsePriceInput;

const blank = (changes: Partial<DraftOptionGroup>): DraftOptionGroup => ({
  id: newId(),
  name: '',
  min: 0,
  max: 1,
  pricing: 'sum',
  options: [option()],
  section: '',
  repeat: false,
  maxEach: 0,
  freeCount: 0,
  extraPrice: '',
  ...changes
});

/** Modelos de grupo para o lojista não começar do zero. */
const TEMPLATES: { label: string; build: () => DraftOptionGroup }[] = [
  {
    label: 'Tamanhos',
    build: () =>
      blank({
        name: 'Tamanho',
        min: 1,
        max: 1,
        options: [option('Pequena', '0,00'), option('Média', '10,00'), option('Grande', '20,00')]
      })
  },
  {
    label: 'Meio a meio',
    build: () => blank({ name: 'Sabores', min: 1, max: 2, pricing: 'highest', options: [option(), option()] })
  },
  {
    label: 'Adicionais',
    build: () =>
      blank({
        name: 'Adicionais',
        min: 0,
        max: 5,
        repeat: true,
        maxEach: 3,
        options: [option('Bacon', '4,00'), option('Cheddar', '3,50')]
      })
  },
  {
    label: 'Complementos grátis',
    build: () =>
      blank({
        name: 'Complementos',
        min: 0,
        max: 8,
        freeCount: 4,
        extraPrice: '2,00',
        options: [option('Granola', '0,00'), option('Banana', '0,00'), option('Leite em pó', '0,00')]
      })
  },
  {
    label: 'Retirar ingredientes',
    build: () =>
      blank({ name: 'Retirar', min: 0, max: 4, options: [option('Sem cebola', '0,00'), option('Sem tomate', '0,00')] })
  }
];

export const toDraftGroups = (groups: ProductOptionGroup[] | undefined): DraftOptionGroup[] =>
  (groups ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    min: group.min,
    max: group.max,
    pricing: group.pricing,
    options: group.options.map((item) => ({
      id: item.id,
      name: item.name,
      price: money(item.price),
      available: item.available !== false
    })),
    section: group.section ?? '',
    repeat: Boolean(group.repeat),
    maxEach: group.maxEach ?? 0,
    freeCount: group.freeCount ?? 0,
    extraPrice: group.extraPrice ? money(group.extraPrice) : '',
    ...(group.showIf ? { showIf: group.showIf } : {}),
    ...(group.libraryId ? { libraryId: group.libraryId } : {}),
    ...(group.librarySize ? { librarySize: group.librarySize } : {})
  }));

/** Converte o formulário em grupos válidos, ou devolve o problema para mostrar ao lojista. */
export function fromDraftGroups(
  groups: DraftOptionGroup[],
  library: OptionLibraryGroup[] = []
): { groups: ProductOptionGroup[] } | { error: string } {
  const result: ProductOptionGroup[] = [];
  for (const group of groups) {
    const source = group.libraryId ? library.find((item) => item.id === group.libraryId) : undefined;
    // Grupo ligado à biblioteca: as opções vêm de lá (o servidor confere de novo ao salvar).
    const options = source
      ? libraryOptions(source, group.librarySize).map((item) => ({
          id: item.id,
          name: item.name,
          price: money(item.price),
          available: item.available !== false
        }))
      : group.options.filter((item) => item.name.trim());
    if (!group.name.trim() && !options.length) continue;
    if (!group.name.trim()) return { error: 'Dê um nome a cada grupo de complementos (ex.: Tamanho, Adicionais).' };
    if (!options.length) return { error: `Cadastre pelo menos uma opção em "${group.name}".` };
    const prices = options.map((item) => parseMoney(item.price));
    if (prices.some((price) => !Number.isFinite(price) || price < 0))
      return { error: `Revise os preços das opções de "${group.name}".` };
    const extraPrice = parseMoney(group.extraPrice);
    if (!Number.isFinite(extraPrice) || extraPrice < 0) return { error: `Revise o preço extra de "${group.name}".` };
    const max = Math.max(1, Math.min(group.repeat ? 200 : options.length, Math.floor(group.max) || 1));
    const min = Math.max(0, Math.min(max, Math.floor(group.min) || 0));
    const pricing = max > 1 ? group.pricing : 'sum';
    const parsed: ProductOptionGroup = {
      id: group.id,
      name: group.name.trim(),
      min,
      max,
      pricing,
      options: options.map((item, index) => ({
        id: item.id,
        name: item.name.trim(),
        price: Math.round(prices[index] * 100) / 100,
        ...(item.available ? {} : { available: false })
      }))
    };
    if (group.section.trim()) parsed.section = group.section.trim();
    if (group.repeat) {
      parsed.repeat = true;
      if (group.maxEach > 0 && group.maxEach < max) parsed.maxEach = Math.floor(group.maxEach);
    }
    if (pricing === 'sum') {
      if (group.freeCount > 0) parsed.freeCount = Math.min(max, Math.floor(group.freeCount));
      if (extraPrice > 0) parsed.extraPrice = Math.round(extraPrice * 100) / 100;
    }
    if (group.showIf?.optionIds.length) parsed.showIf = group.showIf;
    if (source) {
      parsed.libraryId = source.id;
      if (group.librarySize) parsed.librarySize = group.librarySize;
    }
    result.push(parsed);
  }
  return { groups: result };
}

type Props = {
  groups: DraftOptionGroup[];
  onChange: (groups: DraftOptionGroup[]) => void;
  /** Biblioteca de complementos da loja, para ligar um grupo a uma lista. */
  library?: OptionLibraryGroup[];
};

/** Editor dos complementos do produto: grupos, regras de escolha e opções com preço. */
export function OptionGroupsEditor({ groups, onChange, library = [] }: Props) {
  /** Opção recém-criada (Enter ou "+ Opção"): o cursor vai direto para o nome dela. */
  const [focusId, setFocusId] = useState<string | null>(null);
  const addOption = (group: DraftOptionGroup) => {
    const created = option();
    setFocusId(created.id);
    update(group.id, { options: [...group.options, created] });
  };
  const update = (id: string, changes: Partial<DraftOptionGroup>) =>
    onChange(groups.map((group) => (group.id === id ? { ...group, ...changes } : group)));
  const updateOption = (groupId: string, optionId: string, changes: Partial<DraftOptionGroup['options'][number]>) =>
    onChange(
      groups.map((group) =>
        group.id !== groupId
          ? group
          : { ...group, options: group.options.map((item) => (item.id === optionId ? { ...item, ...changes } : item)) }
      )
    );
  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= groups.length) return;
    const next = [...groups];
    [next[index], next[target]] = [next[target], next[index]];
    // Condição só pode olhar para um grupo de cima: ao trocar a ordem, a que ficou inválida cai.
    onChange(
      next.map((group, position) =>
        group.showIf && !next.slice(0, position).some((candidate) => candidate.id === group.showIf!.groupId)
          ? { ...group, showIf: undefined }
          : group
      )
    );
  };
  const duplicate = (index: number) => {
    const source = groups[index];
    const copy: DraftOptionGroup = {
      ...source,
      id: newId(),
      name: source.name.replace(/\d+/, (value) => String(Number(value) + 1)),
      section: source.section.replace(/\d+/, (value) => String(Number(value) + 1)),
      // Opções da biblioteca mantêm os ids (são as mesmas); as digitadas ganham ids novos.
      options: source.libraryId ? source.options : source.options.map((item) => ({ ...item, id: newId() })),
      showIf: undefined
    };
    onChange([...groups.slice(0, index + 1), copy, ...groups.slice(index + 1)]);
  };

  return (
    <section className="menu-options">
      <header>
        <strong>Complementos</strong>
        <small>
          Crie um grupo (ex.: Adicionais), digite o nome e o preço de cada opção e diga quantas o cliente pode escolher.
          Enter cria a próxima opção.
        </small>
        <button
          type="button"
          className="menu-option-new"
          onClick={() => {
            const created = blank({ options: [option()] });
            setFocusId(created.id);
            onChange([...groups, created]);
          }}
        >
          + Novo grupo
        </button>
      </header>
      {groups.map((group, index) => {
        const source = group.libraryId ? library.find((item) => item.id === group.libraryId) : undefined;
        const options = source
          ? libraryOptions(source, group.librarySize).map((item) => ({
              id: item.id,
              name: item.name,
              price: money(item.price),
              available: item.available !== false
            }))
          : group.options;
        const filled = options.filter((item) => item.name.trim()).length || 1;
        const earlier = groups.slice(0, index).filter((candidate) => candidate.name.trim());
        const condition = group.showIf ? groups.find((candidate) => candidate.id === group.showIf!.groupId) : undefined;
        const preview = {
          min: group.min,
          max: group.repeat ? group.max : Math.min(group.max, filled),
          repeat: group.repeat,
          maxEach: group.maxEach || undefined,
          freeCount: group.freeCount || undefined,
          extraPrice: parseMoney(group.extraPrice) || undefined,
          pricing: group.pricing
        };
        return (
          <fieldset key={group.id} className="menu-option-group">
            <div className="menu-option-group-head">
              <input
                value={group.name}
                onChange={(event) => update(group.id, { name: event.target.value })}
                onKeyDown={(event) => {
                  // Enter no nome do grupo leva para a primeira opção.
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  if (group.options[0]) setFocusId(group.options[0].id);
                }}
                ref={(element) => {
                  if (element && focusId === group.id) {
                    element.focus();
                    setFocusId(null);
                  }
                }}
                placeholder="Nome do grupo (ex.: Adicionais, Molhos, Ponto da carne)"
                aria-label="Nome do grupo"
                maxLength={60}
              />
              <div className="menu-option-group-tools">
                <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Subir grupo">
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(index, 1)}
                  disabled={index === groups.length - 1}
                  aria-label="Descer grupo"
                >
                  ↓
                </button>
                <button type="button" onClick={() => duplicate(index)} title="Duplicar (ex.: Pizza 1 → Pizza 2)">
                  Duplicar
                </button>
                <button
                  type="button"
                  className="menu-option-remove"
                  onClick={() =>
                    onChange(
                      groups
                        .filter((item) => item.id !== group.id)
                        .map((item) => (item.showIf?.groupId === group.id ? { ...item, showIf: undefined } : item))
                    )
                  }
                  aria-label={`Remover o grupo ${group.name || 'sem nome'}`}
                >
                  Remover
                </button>
              </div>
            </div>
            <div className="menu-option-rules">
              <label>
                <span>Escolher no mínimo</span>
                <input
                  type="number"
                  min={0}
                  value={group.min}
                  onChange={(event) => update(group.id, { min: Math.max(0, Number(event.target.value) || 0) })}
                />
              </label>
              <label>
                <span>No máximo</span>
                <input
                  type="number"
                  min={1}
                  value={group.max}
                  onChange={(event) => update(group.id, { max: Math.max(1, Number(event.target.value) || 1) })}
                />
              </label>
              <em>{[groupRule(preview), ...groupHints(preview)].join(' · ')}</em>
            </div>
            {/* O que pouca loja usa fica guardado: etapa, cobrança, quantidade, grátis e condição. */}
            <details
              className="menu-option-more"
              open={Boolean(
                group.section ||
                  group.repeat ||
                  group.freeCount ||
                  group.extraPrice ||
                  group.showIf ||
                  group.pricing !== 'sum'
              )}
            >
              <summary>Mais opções</summary>
              <div className="menu-option-rules">
                <label className="menu-option-section">
                  <span>Etapa (opcional)</span>
                  <input
                    value={group.section}
                    maxLength={40}
                    placeholder="Ex.: Pizza 1"
                    onChange={(event) => update(group.id, { section: event.target.value })}
                  />
                </label>
                {group.max > 1 && (
                  <label>
                    <span>Cobrança</span>
                    <select
                      value={group.pricing}
                      onChange={(event) =>
                        update(group.id, { pricing: event.target.value as DraftOptionGroup['pricing'] })
                      }
                    >
                      <option value="sum">Somar as escolhidas</option>
                      <option value="highest">Cobrar a mais cara</option>
                      <option value="average">Cobrar a média</option>
                    </select>
                  </label>
                )}
              </div>
              <div className="menu-option-extras">
                <label className="menu-option-check">
                  <input
                    type="checkbox"
                    checked={group.repeat}
                    onChange={(event) => update(group.id, { repeat: event.target.checked })}
                  />
                  <span>Quantidade por opção (− / +)</span>
                </label>
                {group.repeat && (
                  <label>
                    <span>Máximo de cada</span>
                    <input
                      type="number"
                      min={0}
                      value={group.maxEach || ''}
                      placeholder="sem limite"
                      onChange={(event) => update(group.id, { maxEach: Math.max(0, Number(event.target.value) || 0) })}
                    />
                  </label>
                )}
                {group.pricing === 'sum' && group.max > 1 && (
                  <>
                    <label>
                      <span>Grátis</span>
                      <input
                        type="number"
                        min={0}
                        value={group.freeCount || ''}
                        placeholder="0"
                        onChange={(event) =>
                          update(group.id, { freeCount: Math.max(0, Number(event.target.value) || 0) })
                        }
                      />
                    </label>
                    <label>
                      <span>Depois, cada uma (R$)</span>
                      <input
                        inputMode="decimal"
                        value={group.extraPrice}
                        placeholder="0,00"
                        onChange={(event) => update(group.id, { extraPrice: event.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
              {earlier.length > 0 && (
                <div className="menu-option-condition">
                  <label>
                    <span>Mostrar este grupo</span>
                    <select
                      value={group.showIf?.groupId ?? ''}
                      onChange={(event) =>
                        update(group.id, {
                          showIf: event.target.value ? { groupId: event.target.value, optionIds: [] } : undefined
                        })
                      }
                    >
                      <option value="">Sempre</option>
                      {earlier.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          Só se escolher em "{candidate.name}"…
                        </option>
                      ))}
                    </select>
                  </label>
                  {condition && (
                    <div className="menu-option-condition-options">
                      {(condition.libraryId
                        ? libraryOptions(
                            library.find((item) => item.id === condition.libraryId) ?? { id: '', name: '', options: [] }
                          )
                        : condition.options
                      )
                        .filter((item) => item.name.trim())
                        .map((item) => (
                          <label key={item.id} className="menu-option-check">
                            <input
                              type="checkbox"
                              checked={group.showIf!.optionIds.includes(item.id)}
                              onChange={(event) =>
                                update(group.id, {
                                  showIf: {
                                    groupId: condition.id,
                                    optionIds: event.target.checked
                                      ? [...group.showIf!.optionIds, item.id]
                                      : group.showIf!.optionIds.filter((id) => id !== item.id)
                                  }
                                })
                              }
                            />
                            <span>{item.name}</span>
                          </label>
                        ))}
                      {!group.showIf!.optionIds.length && (
                        <small className="menu-option-warning">Marque a opção que faz este grupo aparecer.</small>
                      )}
                    </div>
                  )}
                </div>
              )}
              {!source && library.length > 0 && (
                <div className="menu-option-library">
                  <label>
                    <span>Opções da biblioteca</span>
                    <select
                      value=""
                      onChange={(event) => {
                        const chosen = library.find((item) => item.id === event.target.value);
                        if (chosen)
                          update(group.id, {
                            libraryId: chosen.id,
                            librarySize: chosen.sizes?.[0],
                            ...(!group.name.trim() ? { name: chosen.name } : {})
                          });
                      }}
                    >
                      <option value="">Digitar aqui (padrão)</option>
                      {library.map((item) => (
                        <option key={item.id} value={item.id}>
                          Usar a lista: {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </details>
            {source && (
              <div className="menu-option-library">
                <label>
                  <span>Opções</span>
                  <select
                    value={group.libraryId ?? ''}
                    onChange={(event) => {
                      const chosen = library.find((item) => item.id === event.target.value);
                      update(group.id, {
                        libraryId: chosen?.id,
                        librarySize: chosen?.sizes?.[0],
                        // Desligar da biblioteca mantém as opções atuais para editar à mão.
                        ...(chosen ? {} : { options: options.map((item) => ({ ...item })) }),
                        ...(chosen && !group.name.trim() ? { name: chosen.name } : {})
                      });
                    }}
                  >
                    <option value="">Digitar aqui</option>
                    {library.map((item) => (
                      <option key={item.id} value={item.id}>
                        Da biblioteca: {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                {source?.sizes?.length ? (
                  <label>
                    <span>Preço da coluna</span>
                    <select
                      value={group.librarySize ?? ''}
                      onChange={(event) => update(group.id, { librarySize: event.target.value || undefined })}
                    >
                      {source.sizes.map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            )}
            {source ? (
              <div className="menu-option-linked">
                <small>
                  {options.length} opções de <b>{source.name}</b>
                  {group.librarySize ? ` (preço ${group.librarySize})` : ''}. Para mudar nome, preço ou pausar, edite na
                  Biblioteca de complementos: muda em todos os produtos que usam a lista.
                </small>
                <ul>
                  {options.slice(0, 12).map((item) => (
                    <li key={item.id} className={item.available ? '' : 'is-paused'}>
                      {item.name}
                      {parseMoney(item.price) > 0 ? ` · R$ ${item.price}` : ''}
                    </li>
                  ))}
                  {options.length > 12 && <li>+{options.length - 12}</li>}
                </ul>
              </div>
            ) : (
              <>
                {group.options.map((item) => (
                  <div key={item.id} className="menu-option-row">
                    <input
                      value={item.name}
                      onChange={(event) => updateOption(group.id, item.id, { name: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        addOption(group);
                      }}
                      ref={(element) => {
                        if (element && focusId === item.id) {
                          element.focus();
                          setFocusId(null);
                        }
                      }}
                      placeholder="Nome (ex.: Bacon, Catupiry)"
                      aria-label="Nome da opção"
                      maxLength={80}
                    />
                    <span className="menu-option-price">
                      R$
                      <input
                        value={item.price}
                        onChange={(event) => updateOption(group.id, item.id, { price: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter') return;
                          event.preventDefault();
                          addOption(group);
                        }}
                        inputMode="decimal"
                        placeholder="0,00"
                        aria-label="Preço da opção"
                      />
                    </span>
                    <label className="menu-option-available" title="Disponível (desmarque quando acabar)">
                      <input
                        type="checkbox"
                        checked={item.available}
                        onChange={(event) => updateOption(group.id, item.id, { available: event.target.checked })}
                      />
                      <span>Disponível</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        update(group.id, { options: group.options.filter((candidate) => candidate.id !== item.id) })
                      }
                      aria-label={`Remover a opção ${item.name || 'sem nome'}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button type="button" className="menu-option-add" onClick={() => addOption(group)}>
                  + Opção
                </button>
              </>
            )}
          </fieldset>
        );
      })}
      <div className="menu-option-templates">
        <span>Ou comece de um modelo:</span>
        {TEMPLATES.map((template) => (
          <button type="button" key={template.label} onClick={() => onChange([...groups, template.build()])}>
            {template.label}
          </button>
        ))}
      </div>
      {groups.some((group) => group.pricing !== 'sum' && group.max > 1) && (
        <p className="menu-option-tip">
          Meio a meio: cadastre os sabores com o preço de cada um. "Cobrar a mais cara" cobra o sabor de maior valor.
        </p>
      )}
    </section>
  );
}
