import { useEffect, useRef, useState } from 'react';
import {
  activeFilterCount,
  CHANNEL_OPTIONS,
  FULFILLMENT_OPTIONS,
  NO_FILTERS,
  SITUATION_OPTIONS,
  SORT_OPTIONS,
  type BoardFilters,
  type BoardSort
} from './operacao';

/** Botão "Filtros" do quadro: canal, tipo de pedido, situação e a ordem das colunas. */
export function BoardFiltersMenu({
  filters,
  onFiltersChange,
  sort,
  onSortChange
}: {
  filters: BoardFilters;
  onFiltersChange: (filters: BoardFilters) => void;
  sort: BoardSort;
  onSortChange: (sort: BoardSort) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const count = activeFilterCount(filters);

  // Fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const group = <K extends keyof BoardFilters>(
    key: K,
    title: string,
    options: { id: BoardFilters[K]; label: string }[]
  ) => (
    <fieldset>
      <legend>{title}</legend>
      {options.map((option) => (
        <label key={String(option.id)} className={filters[key] === option.id ? 'is-on' : ''}>
          <input
            type="radio"
            name={`pdv-filter-${key}`}
            checked={filters[key] === option.id}
            onChange={() => onFiltersChange({ ...filters, [key]: option.id })}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );

  return (
    <div className="pdv-filters" ref={box}>
      <button
        type="button"
        className={`pdv-filters-toggle${count ? ' is-on' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        Filtros{count ? ` · ${count}` : ''}
      </button>
      {open && (
        <div className="pdv-filters-panel" role="dialog" aria-label="Filtros e ordem do quadro">
          {group('channel', 'Canal', CHANNEL_OPTIONS)}
          {group('fulfillment', 'Tipo de pedido', FULFILLMENT_OPTIONS)}
          {group('situation', 'Situação', SITUATION_OPTIONS)}
          <fieldset>
            <legend>Ordem das colunas</legend>
            {SORT_OPTIONS.map((option) => (
              <label key={option.id} className={sort === option.id ? 'is-on' : ''}>
                <input
                  type="radio"
                  name="pdv-sort"
                  checked={sort === option.id}
                  onChange={() => onSortChange(option.id)}
                />
                {option.label}
              </label>
            ))}
          </fieldset>
          <footer>
            <button type="button" disabled={!count} onClick={() => onFiltersChange(NO_FILTERS)}>
              Limpar filtros
            </button>
            <button type="button" className="primary" onClick={() => setOpen(false)}>
              Pronto
            </button>
          </footer>
        </div>
      )}
    </div>
  );
}
