import { useEffect, useMemo, useRef, useState } from 'react';
import type { MenuProduct, OrderItemOption, ProductOptionGroup } from '../types';
import {
  defaultSelection,
  groupHints,
  groupRule,
  groupVisible,
  lineKey,
  resolveSelection,
  startingPrice,
  type OptionSelection
} from '../utils/productOptions';
import { ProductArt } from './ProductArt';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export type OptionsChoice = {
  selection: OptionSelection[];
  options: OrderItemOption[];
  unitPrice: number;
  quantity: number;
  note: string;
};

type Props = {
  product: MenuProduct;
  /** Escolha anterior, ao editar um item do carrinho. */
  initial?: { selection: OptionSelection[]; quantity: number; note: string };
  /** Mostra o campo de observação do item. */
  allowNote?: boolean;
  confirmLabel?: string;
  onClose: () => void;
  /**
   * Uma escolha por linha do carrinho. Com quantidade 2 ou mais e pergunta por unidade (borda de cada pizza),
   * unidades com respostas diferentes viram linhas separadas; as iguais ficam juntas.
   */
  onConfirm: (choices: OptionsChoice[]) => void;
};

/** Tira as escolhas dos grupos que ficaram escondidos (ex.: desmarcou "Quero combo": some a bebida do combo). */
function prune(groups: ProductOptionGroup[], selection: OptionSelection[]) {
  return selection.map((item) => {
    const group = groups.find((candidate) => candidate.id === item.groupId);
    return group && !groupVisible(group, selection) ? { ...item, optionIds: [] } : item;
  });
}

/**
 * Janela de escolha dos complementos (tamanho, sabores, adicionais), com observação e quantidade.
 * Os grupos aparecem em etapas ("Pizza 1", "Pizza 2", "Bebida"), com a barra do que falta. Grupos com
 * quantidade têm − / + por opção; grupos condicionais só aparecem quando a opção que os libera é escolhida.
 * O botão só libera quando todas as escolhas obrigatórias foram feitas. Grupos "por unidade" (borda da pizza)
 * aparecem de novo para cada unidade a mais da quantidade: "Pizza 2 · Borda", "Pizza 3 · Borda"…
 */
export function ProductOptionsDialog({
  product,
  initial,
  allowNote = true,
  confirmLabel = 'Adicionar',
  onClose,
  onConfirm
}: Props) {
  const [selection, setSelection] = useState<OptionSelection[]>(() => initial?.selection ?? defaultSelection(product));
  const [quantity, setQuantity] = useState(initial?.quantity ?? 1);
  const [note, setNote] = useState(initial?.note ?? '');
  /** Respostas das unidades 2, 3… nos grupos por unidade (índice 0 = unidade 2). */
  const [unitPicks, setUnitPicks] = useState<Record<string, string[]>[]>([]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const groupRefs = useRef(new Map<string, HTMLFieldSetElement>());
  const groups = product.optionGroups ?? [];

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const picked = (groupId: string) => selection.find((item) => item.groupId === groupId)?.optionIds ?? [];
  const visible = groups.filter((group) => groupVisible(group, selection));
  const pending = visible.filter((group) => picked(group.id).length < group.min);
  const required = visible.filter((group) => group.min > 0);

  /** Completou um grupo obrigatório de uma escolha: rola até o próximo que falta (como no iFood). */
  const advance = (next: OptionSelection[], from: ProductOptionGroup) => {
    const ids = next.find((item) => item.groupId === from.id)?.optionIds ?? [];
    if (from.repeat || ids.length < from.max) return;
    const after = groups
      .slice(groups.indexOf(from) + 1)
      .find(
        (group) =>
          groupVisible(group, next) &&
          (next.find((item) => item.groupId === group.id)?.optionIds.length ?? 0) < group.min
      );
    if (after)
      window.setTimeout(
        () => groupRefs.current.get(after.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        120
      );
  };

  const update = (group: ProductOptionGroup, change: (ids: string[]) => string[]) => {
    setSelection((current) => {
      const others = current.filter((item) => item.groupId !== group.id);
      const ids = current.find((item) => item.groupId === group.id)?.optionIds ?? [];
      const next = prune(groups, [...others, { groupId: group.id, optionIds: change(ids) }]);
      advance(next, group);
      return next;
    });
  };

  const toggle = (group: ProductOptionGroup, optionId: string) =>
    update(group, (ids) =>
      group.max === 1
        ? [optionId]
        : ids.includes(optionId)
          ? ids.filter((id) => id !== optionId)
          : ids.length < group.max
            ? [...ids, optionId]
            : ids
    );

  const step = (group: ProductOptionGroup, optionId: string, delta: 1 | -1) =>
    update(group, (ids) => {
      if (delta < 0) {
        const index = ids.lastIndexOf(optionId);
        return index < 0 ? ids : [...ids.slice(0, index), ...ids.slice(index + 1)];
      }
      const count = ids.filter((id) => id === optionId).length;
      return ids.length < group.max && count < (group.maxEach ?? group.max) ? [...ids, optionId] : ids;
    });

  const result = useMemo(() => resolveSelection(product, selection), [product, selection]);
  const missing = pending[0];

  // Pergunta por unidade (borda de cada pizza): as outras unidades repetem o resto da escolha.
  const unitGroups = visible.filter((group) => group.perUnit);
  const extraUnits = unitGroups.length ? quantity - 1 : 0;
  const unitIds = (index: number, groupId: string) => unitPicks[index]?.[groupId] ?? [];
  const unitSelection = (index: number): OptionSelection[] => [
    ...selection.filter((item) => !groups.some((group) => group.perUnit && group.id === item.groupId)),
    ...groups
      .filter((group) => group.perUnit)
      .map((group) => ({ groupId: group.id, optionIds: unitIds(index, group.id) }))
  ];
  const unitResults = Array.from({ length: extraUnits }, (_, index) => resolveSelection(product, unitSelection(index)));
  const unitMissing = (() => {
    for (let index = 0; index < extraUnits; index += 1) {
      const group = unitGroups.find((candidate) => unitIds(index, candidate.id).length < candidate.min);
      if (group) return { index, group };
    }
    return null;
  })();
  const failed = 'error' in result || unitResults.some((item) => 'error' in item);
  const total =
    'error' in result
      ? 0
      : extraUnits
        ? result.unitPrice + unitResults.reduce((sum, item) => sum + ('error' in item ? 0 : item.unitPrice), 0)
        : result.unitPrice * quantity;
  const toggleUnit = (index: number, group: ProductOptionGroup, optionId: string) =>
    setUnitPicks((current) => {
      const next = [...current];
      const ids = next[index]?.[group.id] ?? [];
      const chosen =
        group.max === 1
          ? [optionId]
          : ids.includes(optionId)
            ? ids.filter((id) => id !== optionId)
            : ids.length < group.max
              ? [...ids, optionId]
              : ids;
      next[index] = { ...next[index], [group.id]: chosen };
      return next;
    });

  const confirm = () => {
    if ('error' in result) return;
    const units = [
      { selection, result },
      ...unitResults.map((item, index) => ({ selection: unitSelection(index), result: item }))
    ];
    const lines = new Map<string, OptionsChoice>();
    for (const unit of units) {
      if ('error' in unit.result) return;
      const chosen = unit.selection.filter((item) => item.optionIds.length);
      const key = lineKey(product.id, chosen, note);
      const line = lines.get(key);
      if (line) line.quantity += 1;
      else
        lines.set(key, {
          selection: chosen,
          options: unit.result.options,
          unitPrice: unit.result.unitPrice,
          quantity: 1,
          note: note.trim()
        });
    }
    // Sem pergunta por unidade, a quantidade inteira vai numa linha só.
    if (!extraUnits) {
      const [only] = lines.values();
      return onConfirm([{ ...only, quantity }]);
    }
    onConfirm([...lines.values()]);
  };

  /** Um grupo de escolhas (o mesmo desenho para a pizza 1 e para as outras unidades). */
  function groupFieldset(
    group: ProductOptionGroup,
    ids: string[],
    actions: {
      refKey: string;
      name: string;
      label: string;
      onToggle: (optionId: string) => void;
      onStep: (optionId: string, delta: 1 | -1) => void;
      onClear: () => void;
    }
  ) {
    const full = ids.length >= group.max;
    const hints = groupHints(group);
    const freeLeft = group.freeCount ? Math.max(0, group.freeCount - ids.length) : 0;
    return (
      <fieldset
        key={actions.refKey}
        className={`options-group${ids.length < group.min ? ' is-pending' : ''}`}
        ref={(element) => {
          if (element) groupRefs.current.set(actions.refKey, element);
          else groupRefs.current.delete(actions.refKey);
        }}
      >
        <legend>
          <span className="options-group-title">
            <strong>{actions.label}</strong>
            {hints.length > 0 && <small>{hints.join(' · ')}</small>}
          </span>
          <span className={`options-rule${ids.length < group.min ? ' is-pending' : ''}`}>
            {ids.length < group.min ? 'Obrigatório · ' : ''}
            {groupRule(group)}
            {group.max > 1 ? ` · ${ids.length}/${group.max}` : ''}
          </span>
        </legend>
        {group.freeCount ? (
          <small className="options-hint">
            {freeLeft > 0
              ? `Ainda ${freeLeft === 1 ? 'falta 1 escolha grátis' : `faltam ${freeLeft} escolhas grátis`}.`
              : 'Escolhas grátis usadas: as próximas são cobradas.'}
          </small>
        ) : null}
        {group.options.map((option) => {
          const count = ids.filter((id) => id === option.id).length;
          const checked = count > 0;
          const unavailable = option.available === false;
          const priceText =
            group.anchor !== undefined
              ? // Meio a meio: só a diferença para o sabor do item (na média, o total já mostra).
                group.pricing === 'highest' && option.price > group.anchor
                ? `+ ${money(option.price - group.anchor)}`
                : ''
              : option.price > 0
                ? // Com preço base (combo), "a mais cara" também é acréscimo: mostra o "+".
                  // Escolha única obrigatória num item de preço zero (o tamanho da pizza) é o próprio preço.
                  (group.pricing === 'sum' || product.price > 0) &&
                  !(product.price === 0 && group.min === 1 && group.max === 1 && !group.showIf && !group.ask)
                  ? `+ ${money(option.price)}`
                  : money(option.price)
                : group.extraPrice && !group.freeCount
                  ? `+ ${money(group.extraPrice)}`
                  : '';
          if (group.repeat)
            return (
              <div
                key={option.id}
                className={`options-option is-stepper${checked ? ' is-checked' : ''}${unavailable ? ' is-unavailable' : ''}`}
              >
                <span>
                  {option.name}
                  {unavailable && <small>Esgotado</small>}
                </span>
                {priceText && <b>{priceText}</b>}
                <span className="options-stepper">
                  <button
                    type="button"
                    disabled={!checked}
                    onClick={() => actions.onStep(option.id, -1)}
                    aria-label={`Tirar um ${option.name}`}
                  >
                    −
                  </button>
                  <output aria-live="polite">{count}</output>
                  <button
                    type="button"
                    disabled={unavailable || full || count >= (group.maxEach ?? group.max)}
                    onClick={() => actions.onStep(option.id, 1)}
                    aria-label={`Mais um ${option.name}`}
                  >
                    +
                  </button>
                </span>
              </div>
            );
          return (
            <label
              key={option.id}
              className={`options-option${checked ? ' is-checked' : ''}${unavailable ? ' is-unavailable' : ''}`}
            >
              <input
                type={group.max === 1 ? 'radio' : 'checkbox'}
                name={actions.name}
                checked={checked}
                disabled={unavailable || (!checked && full && group.max > 1)}
                onChange={() => actions.onToggle(option.id)}
              />
              <span>
                {option.name}
                {unavailable && <small>Esgotado</small>}
              </span>
              {priceText && <b>{priceText}</b>}
            </label>
          );
        })}
        {group.anchor !== undefined ? (
          <small className="options-hint">
            {group.pricing === 'highest'
              ? 'A pizza sai pelo preço do sabor mais caro.'
              : 'A pizza sai pela média dos preços dos sabores.'}
          </small>
        ) : (
          group.max > 1 &&
          group.pricing !== 'sum' && (
            <small className="options-hint">
              {group.pricing === 'highest' ? 'Cobrado pelo de maior valor.' : 'Cobrado pela média dos escolhidos.'}
            </small>
          )
        )}
        {group.max === 1 && group.min === 0 && ids.length > 0 && (
          <button type="button" className="options-clear" onClick={actions.onClear}>
            Tirar a escolha
          </button>
        )}
      </fieldset>
    );
  }

  return (
    <div className="options-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="options-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="options-title"
        tabIndex={-1}
        ref={dialogRef}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="options-header">
          <span className="options-photo">
            {product.image ? (
              <img src={product.image} alt="" />
            ) : (
              <ProductArt category={product.category} name={product.name} />
            )}
          </span>
          <div>
            <h2 id="options-title">{product.name}</h2>
            {product.description && <p>{product.description}</p>}
            {/* O mesmo "a partir de" do cardápio: com o tamanho obrigatório mais barato (e a promoção, se houver). */}
            <b>{groups.length ? `A partir de ${money(startingPrice(product))}` : money(startingPrice(product))}</b>
          </div>
          <button type="button" className="options-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </header>
        {required.length > 1 && (
          <div className="options-progress" aria-label="Escolhas obrigatórias">
            <span>
              {required.length - pending.length} de {required.length} escolhas obrigatórias
            </span>
            <i>
              <b style={{ width: `${((required.length - pending.length) / required.length) * 100}%` }} />
            </i>
          </div>
        )}
        <div className="options-body">
          {visible.map((group, index) => {
            const newSection = group.section && group.section !== visible[index - 1]?.section;
            return (
              <div key={group.id} className="options-step">
                {newSection && <h3 className="options-section">{group.section}</h3>}
                {groupFieldset(group, picked(group.id), {
                  refKey: group.id,
                  name: `grupo-${group.id}`,
                  label: group.perUnit && extraUnits ? `Pizza 1 · ${group.name}` : group.name,
                  onToggle: (optionId) => toggle(group, optionId),
                  onStep: (optionId, delta) => step(group, optionId, delta),
                  onClear: () => update(group, () => [])
                })}
                {/* As outras pizzas da quantidade logo abaixo: "Pizza 2 · Borda", "Pizza 3 · Borda"… */}
                {group.perUnit &&
                  Array.from({ length: extraUnits }, (_, unit) =>
                    groupFieldset(group, unitIds(unit, group.id), {
                      refKey: `${group.id}#${unit}`,
                      name: `grupo-${group.id}-${unit + 2}`,
                      label: `Pizza ${unit + 2} · ${group.name}`,
                      onToggle: (optionId) => toggleUnit(unit, group, optionId),
                      onStep: () => undefined,
                      onClear: () =>
                        setUnitPicks((current) => {
                          const next = [...current];
                          next[unit] = { ...next[unit], [group.id]: [] };
                          return next;
                        })
                    })
                  )}
              </div>
            );
          })}
          {allowNote && (
            <label className="options-note">
              <span>Alguma observação?</span>
              <textarea
                value={note}
                maxLength={140}
                rows={2}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Ex.: sem cebola, ponto da carne…"
              />
            </label>
          )}
        </div>
        <footer className="options-footer">
          <div className="options-quantity" aria-label="Quantidade">
            <button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} aria-label="Diminuir">
              −
            </button>
            <b>{quantity}</b>
            <button type="button" onClick={() => setQuantity((value) => Math.min(50, value + 1))} aria-label="Aumentar">
              +
            </button>
          </div>
          <button
            type="button"
            className="options-confirm"
            disabled={failed && !missing && !unitMissing}
            aria-disabled={failed}
            // Faltando escolha, o botão leva até ela em vez de ficar parado.
            onClick={() => {
              if (!failed) return confirm();
              const key = missing ? missing.id : unitMissing ? `${unitMissing.group.id}#${unitMissing.index}` : '';
              groupRefs.current.get(key)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            {failed
              ? missing
                ? `Escolha: ${missing.section ? `${missing.section} · ` : ''}${missing.perUnit && extraUnits ? 'Pizza 1 · ' : ''}${missing.name}`
                : unitMissing
                  ? `Escolha: Pizza ${unitMissing.index + 2} · ${unitMissing.group.name}`
                  : 'Revise as opções'
              : `${confirmLabel} · ${money(total)}`}
          </button>
        </footer>
      </div>
    </div>
  );
}
