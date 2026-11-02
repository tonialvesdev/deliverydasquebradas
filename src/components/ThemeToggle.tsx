import { useTheme } from '../hooks/useTheme';

/**
 * Alterna entre claro e noite. O ícone mostra o tema atual (sol no claro, lua no
 * noturno) e o rótulo diz o que o clique faz.
 */
export function ThemeToggle({ floating = false }: { floating?: boolean }) {
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Modo claro' : 'Modo noite';
  return (
    <button
      type="button"
      className={`theme-toggle${floating ? ' theme-toggle-floating' : ''}`}
      onClick={(event) => {
        // Teclado (Enter/Espaço) não tem coordenada: o círculo sai do centro do botão.
        const box = event.currentTarget.getBoundingClientRect();
        toggle(
          event.detail
            ? { x: event.clientX, y: event.clientY }
            : { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        );
      }}
      aria-label={`Ativar ${label.toLowerCase()}`}
      title={label}
    >
      <span className={`theme-toggle-icon ${isDark ? 'is-moon' : 'is-sun'}`} aria-hidden="true">
        {isDark ? (
          <svg key="moon" viewBox="0 0 24 24">
            <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
          </svg>
        ) : (
          <svg key="sun" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
          </svg>
        )}
      </span>
      <span className="theme-toggle-label">{label}</span>
    </button>
  );
}
