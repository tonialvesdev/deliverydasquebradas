import { useEffect, useMemo, useRef, useState } from 'react';
import type { MenuProduct, OrderItemOption } from '../types';
import {
  defaultSelection,
  groupRule,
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
  onConfirm: (choice: OptionsChoice) => void;
};

/**
 * Janela de escolha dos complementos (tamanho, sabores, adicionais), com observação
 * e quantidade. O botão só libera quando todas as escolhas obrigatórias foram feitas.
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
  const dialogRef = useRef<HTMLDivElement>(null);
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
  const toggle = (groupId: string, optionId: string, max: number) => {
    setSelection((current) => {
      const others = current.filter((item) => item.groupId !== groupId);
      const ids = current.find((item) => item.groupId === groupId)?.optionIds ?? [];
      const next =
        max === 1
          ? [optionId]
          : ids.includes(optionId)
            ? ids.filter((id) => id !== optionId)
            : ids.length < max
              ? [...ids, optionId]
              : ids;
      return [...others, { groupId, optionIds: next }];
    });
  };

  const result = useMemo(() => resolveSelection(product, selection), [product, selection]);
  const missing = groups.find((group) => picked(group.id).length < group.min);

  const confirm = () => {
    if ('error' in result) return;
    onConfirm({
      selection: selection.filter((item) => item.optionIds.length),
      options: result.options,
      unitPrice: result.unitPrice,
      quantity,
      note: note.trim()
    });
  };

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
        <div className="options-body">
          {groups.map((group) => {
            const ids = picked(group.id);
            const full = ids.length >= group.max;
            return (
              <fieldset key={group.id} className="options-group">
                <legend>
                  <strong>{group.name}</strong>
                  <span className={`options-rule${ids.length < group.min ? ' is-pending' : ''}`}>
                    {groupRule(group)}
                    {group.max > 1 ? ` · ${ids.length}/${group.max}` : ''}
                  </span>
                </legend>
                {group.options.map((option) => {
                  const checked = ids.includes(option.id);
                  const unavailable = option.available === false;
                  const priceText =
                    option.price > 0
                      ? group.pricing === 'sum'
                        ? `+ ${money(option.price)}`
                        : money(option.price)
                      : '';
                  return (
                    <label
                      key={option.id}
                      className={`options-option${checked ? ' is-checked' : ''}${unavailable ? ' is-unavailable' : ''}`}
                    >
                      <input
                        type={group.max === 1 ? 'radio' : 'checkbox'}
                        name={`grupo-${group.id}`}
                        checked={checked}
                        disabled={unavailable || (!checked && full && group.max > 1)}
                        onChange={() => toggle(group.id, option.id, group.max)}
                      />
                      <span>
                        {option.name}
                        {unavailable && <small>Esgotado</small>}
                      </span>
                      {priceText && <b>{priceText}</b>}
                    </label>
                  );
                })}
                {group.max > 1 && group.pricing !== 'sum' && (
                  <small className="options-hint">
                    {group.pricing === 'highest'
                      ? 'Cobrado pelo de maior valor.'
                      : 'Cobrado pela média dos escolhidos.'}
                  </small>
                )}
              </fieldset>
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
          <button type="button" className="options-confirm" disabled={'error' in result} onClick={confirm}>
            {'error' in result
              ? missing
                ? `Escolha: ${missing.name}`
                : 'Revise as opções'
              : `${confirmLabel} · ${money(result.unitPrice * quantity)}`}
          </button>
        </footer>
      </div>
    </div>
  );
}
