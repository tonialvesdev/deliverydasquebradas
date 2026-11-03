import { useEffect, useRef, useState } from 'react';

export type MenuAction = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean } | 'divider';

/** Botão "⋮" com uma lista de ações. Fecha com Esc, ao escolher ou ao clicar fora. */
export function ActionMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    rootRef.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div className="menu-actions" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="menu-actions-toggle"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true">⋮</span>
      </button>
      {open && (
        <div className="menu-actions-list" role="menu" aria-label={label}>
          {actions.map((action, index) =>
            action === 'divider' ? (
              <hr key={`d${index}`} />
            ) : (
              <button
                key={action.label}
                type="button"
                role="menuitem"
                className={action.danger ? 'is-danger' : undefined}
                disabled={action.disabled}
                onClick={() => {
                  setOpen(false);
                  action.onSelect();
                }}
              >
                {action.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
