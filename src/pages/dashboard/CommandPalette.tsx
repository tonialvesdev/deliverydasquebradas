import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Icon } from '../../components/Icon';
import type { AccessSummary } from '../../types';
import { allowedArea, entryArea, MODULES, searchModules, type ModuleEntry } from './moduleCatalog';

type Props = {
  open: boolean;
  access: AccessSummary;
  onClose: () => void;
  onOpen: (entry: ModuleEntry) => void;
};

/** Busca rápida de módulos (Ctrl+K / ⌘K): digita, escolhe com as setas e abre com Enter. */
export function CommandPalette({ open, access, onClose, onOpen }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  const results = useMemo(() => {
    const mine = MODULES.filter((entry) => !entry.soon && allowedArea(access.permissions, entryArea(entry)));
    return searchModules(mine, query);
  }, [access.permissions, query]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery('');
      setSelected(0);
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const choose = (entry: ModuleEntry | undefined) => {
    if (!entry) return;
    onClose();
    onOpen(entry);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected((current) => Math.max(0, Math.min(current + 1, results.length - 1)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[selected]);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="command-palette"
      aria-label="Procurar módulo"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <label className="command-palette-search">
        <span aria-hidden="true">
          <Icon name="search" />
        </span>
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Procurar módulo… (caixa, cupons, impressora)"
          aria-label="Procurar módulo"
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-results"
          aria-activedescendant={results[selected] ? `comando-${results[selected].id}` : undefined}
        />
        <kbd>Esc</kbd>
      </label>
      <ul id="command-palette-results" ref={listRef} role="listbox" aria-label="Módulos">
        {results.map((entry, index) => (
          <li
            key={entry.id}
            id={`comando-${entry.id}`}
            role="option"
            aria-selected={index === selected}
            data-index={index}
            className={index === selected ? 'is-selected' : undefined}
            style={{ '--item-color': entry.color } as CSSProperties}
            onMouseMove={() => setSelected(index)}
            onClick={() => choose(entry)}
          >
            <span className="command-palette-icon" aria-hidden="true">
              <Icon name={entry.icon} />
            </span>
            <span>
              <strong>{entry.label}</strong>
              <small>{entry.description}</small>
            </span>
            <em>{entry.group}</em>
          </li>
        ))}
        {!results.length && (
          <li className="command-palette-empty" role="presentation">
            Nenhum módulo com “{query}”.
          </li>
        )}
      </ul>
    </dialog>
  );
}
