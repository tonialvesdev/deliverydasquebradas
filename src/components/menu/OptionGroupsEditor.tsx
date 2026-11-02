import type { ProductOptionGroup } from '../../types';
import { groupRule } from '../../utils/productOptions';

/** Grupo como o formulário edita: preços em texto ("4,50"), convertidos ao salvar. */
export type DraftOptionGroup = {
  id: string;
  name: string;
  min: number;
  max: number;
  pricing: ProductOptionGroup['pricing'];
  options: { id: string; name: string; price: string; available: boolean }[];
};

const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `opcao-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const option = (name = '', price = '') => ({ id: newId(), name, price, available: true });

/** Modelos prontos para o lojista não começar do zero. */
const TEMPLATES: { label: string; build: () => DraftOptionGroup }[] = [
  {
    label: 'Tamanhos',
    build: () => ({
      id: newId(),
      name: 'Tamanho',
      min: 1,
      max: 1,
      pricing: 'sum',
      options: [option('Pequena', '0,00'), option('Média', '10,00'), option('Grande', '20,00')]
    })
  },
  {
    label: 'Meio a meio',
    build: () => ({ id: newId(), name: 'Sabores', min: 1, max: 2, pricing: 'highest', options: [option(), option()] })
  },
  {
    label: 'Adicionais',
    build: () => ({
      id: newId(),
      name: 'Adicionais',
      min: 0,
      max: 3,
      pricing: 'sum',
      options: [option('Bacon', '4,00'), option('Cheddar', '3,50')]
    })
  },
  {
    label: 'Grupo em branco',
    build: () => ({ id: newId(), name: '', min: 0, max: 1, pricing: 'sum', options: [option()] })
  }
];

export const toDraftGroups = (groups: ProductOptionGroup[] | undefined): DraftOptionGroup[] =>
  (groups ?? []).map((group) => ({
    ...group,
    options: group.options.map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price.toFixed(2).replace('.', ','),
      available: item.available !== false
    }))
  }));

/** Converte o formulário em grupos válidos, ou devolve o problema para mostrar ao lojista. */
export function fromDraftGroups(groups: DraftOptionGroup[]): { groups: ProductOptionGroup[] } | { error: string } {
  const result: ProductOptionGroup[] = [];
  for (const group of groups) {
    const options = group.options.filter((item) => item.name.trim());
    if (!group.name.trim() && !options.length) continue;
    if (!group.name.trim()) return { error: 'Dê um nome a cada grupo de complementos (ex.: Tamanho, Adicionais).' };
    if (!options.length) return { error: `Cadastre pelo menos uma opção em "${group.name}".` };
    const prices = options.map((item) => Number(item.price.replace(',', '.') || '0'));
    if (prices.some((price) => !Number.isFinite(price) || price < 0))
      return { error: `Revise os preços das opções de "${group.name}".` };
    const max = Math.max(1, Math.min(options.length, Math.floor(group.max) || 1));
    const min = Math.max(0, Math.min(max, Math.floor(group.min) || 0));
    result.push({
      id: group.id,
      name: group.name.trim(),
      min,
      max,
      pricing: max > 1 ? group.pricing : 'sum',
      options: options.map((item, index) => ({
        id: item.id,
        name: item.name.trim(),
        price: Math.round(prices[index] * 100) / 100,
        ...(item.available ? {} : { available: false })
      }))
    });
  }
  return { groups: result };
}

type Props = { groups: DraftOptionGroup[]; onChange: (groups: DraftOptionGroup[]) => void };

/** Editor dos complementos do produto: grupos, regras de escolha e opções com preço. */
export function OptionGroupsEditor({ groups, onChange }: Props) {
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

  return (
    <section className="menu-options">
      <header>
        <strong>Complementos</strong>
        <small>Tamanhos, sabores (meio a meio), adicionais. O cliente escolhe ao pedir.</small>
      </header>
      {groups.map((group) => {
        const filled = group.options.filter((item) => item.name.trim()).length || 1;
        return (
          <fieldset key={group.id} className="menu-option-group">
            <div className="menu-option-group-head">
              <input
                value={group.name}
                onChange={(event) => update(group.id, { name: event.target.value })}
                placeholder="Nome do grupo (ex.: Tamanho)"
                aria-label="Nome do grupo"
                maxLength={60}
              />
              <button
                type="button"
                className="menu-option-remove"
                onClick={() => onChange(groups.filter((item) => item.id !== group.id))}
                aria-label={`Remover o grupo ${group.name || 'sem nome'}`}
              >
                Remover grupo
              </button>
            </div>
            <div className="menu-option-rules">
              <label>
                <span>Mínimo</span>
                <input
                  type="number"
                  min={0}
                  value={group.min}
                  onChange={(event) => update(group.id, { min: Math.max(0, Number(event.target.value) || 0) })}
                />
              </label>
              <label>
                <span>Máximo</span>
                <input
                  type="number"
                  min={1}
                  value={group.max}
                  onChange={(event) => update(group.id, { max: Math.max(1, Number(event.target.value) || 1) })}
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
              <em>{groupRule({ min: Math.min(group.min, group.max, filled), max: Math.min(group.max, filled) })}</em>
            </div>
            {group.options.map((item) => (
              <div key={item.id} className="menu-option-row">
                <input
                  value={item.name}
                  onChange={(event) => updateOption(group.id, item.id, { name: event.target.value })}
                  placeholder="Opção (ex.: Grande, Calabresa, Bacon)"
                  aria-label="Nome da opção"
                  maxLength={80}
                />
                <input
                  value={item.price}
                  onChange={(event) => updateOption(group.id, item.id, { price: event.target.value })}
                  inputMode="decimal"
                  placeholder="0,00"
                  aria-label="Preço da opção"
                />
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
            <button
              type="button"
              className="menu-option-add"
              onClick={() => update(group.id, { options: [...group.options, option()] })}
            >
              + Opção
            </button>
          </fieldset>
        );
      })}
      <div className="menu-option-templates">
        <span>Adicionar:</span>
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
