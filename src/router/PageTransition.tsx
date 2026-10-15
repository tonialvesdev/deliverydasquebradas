import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { prefersReducedMotion } from '../components/motion';

/**
 * Transição de entrada entre rotas.
 * A `key` no pathname faz o React remontar o bloco a cada navegação, o que
 * reinicia a animação CSS sem precisar de biblioteca de animação.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();

  useEffect(() => {
    if (prefersReducedMotion()) return;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  return (
    <div className="page-transition" key={pathname}>
      {children}
    </div>
  );
}
