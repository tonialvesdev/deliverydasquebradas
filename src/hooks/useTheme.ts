import { useCallback, useSyncExternalStore } from 'react';
import { withViewTransition } from '../utils/transicoes';

export type Theme = 'light' | 'dark';

/** Mesma chave lida pelo script do index.html, que aplica o tema antes da primeira pintura. */
export const THEME_KEY = 'maispedido-theme';

const THEME_COLORS: Record<Theme, string> = { light: '#f6f6f2', dark: '#101010' };
const listeners = new Set<() => void>();

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function currentTheme(): Theme {
  const applied = document.documentElement.dataset.theme;
  if (applied === 'light' || applied === 'dark') return applied;
  return storedTheme() ?? systemTheme();
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
  // No app desktop, a barra de título (fora da página) acompanha o tema.
  window.maispedidoDesktop?.avisarTema(theme);
}

// O tema inicial é aplicado pelo script do index.html; aqui só avisamos a barra do app desktop.
if (typeof window !== 'undefined') window.maispedidoDesktop?.avisarTema(currentTheme());

function setTheme(theme: Theme) {
  applyTheme(theme);
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* armazenamento bloqueado: o tema vale só até recarregar */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Sem escolha salva, acompanha o sistema operacional.
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const onSystemChange = () => {
    if (storedTheme()) return;
    applyTheme(systemTheme());
    listener();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_KEY) return;
    applyTheme(storedTheme() ?? systemTheme());
    listener();
  };
  media?.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Com o ponto do clique, o tema novo se espalha em círculo a partir dele (View
 * Transitions). Sem suporte ou com movimento reduzido, troca na hora.
 */
function setThemeFrom(theme: Theme, origin?: { x: number; y: number }) {
  if (!origin) return setTheme(theme);
  const transition = withViewTransition(() => setTheme(theme), 'theme-transition');
  if (!transition) return;
  const radius = Math.hypot(
    Math.max(origin.x, window.innerWidth - origin.x),
    Math.max(origin.y, window.innerHeight - origin.y)
  );
  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`]
        },
        { duration: 560, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
      );
    })
    .catch(() => undefined);
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => 'light' as Theme);
  const toggle = useCallback(
    (origin?: { x: number; y: number }) => setThemeFrom(currentTheme() === 'dark' ? 'light' : 'dark', origin),
    []
  );
  return { theme, toggle };
}
