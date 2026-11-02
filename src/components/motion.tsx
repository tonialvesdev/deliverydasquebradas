import { useEffect, useRef, useState } from 'react';

/** Lê a preferência de movimento reduzido do sistema, com segurança. */
export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function easeOutCubic(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

const DURATION = 900;

/**
 * Número que sobe até o valor final.
 * Com movimento reduzido (ou sem requestAnimationFrame), mostra o valor direto.
 */
export function AnimatedNumber({
  value,
  start = 0,
  duration = DURATION
}: {
  value: number;
  start?: number;
  duration?: number;
}) {
  const [display, setDisplay] = useState(value);
  const previous = useRef<number | null>(null);

  useEffect(() => {
    if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      setDisplay(value);
      previous.current = value;
      return;
    }

    const from = previous.current ?? start;
    previous.current = value;

    if (from === value) {
      setDisplay(value);
      return;
    }

    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - began) / duration);
      setDisplay(Math.round(from + (value - from) * easeOutCubic(progress)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    // No StrictMode o efeito roda duas vezes: cancelar evita duas animações concorrentes
    // e permite que a segunda execução reinicie a contagem do zero.
    return () => {
      cancelAnimationFrame(frame);
      previous.current = start;
    };
  }, [value, start, duration]);

  return <>{display}</>;
}

/**
 * Marca os filhos diretos com `.is-visible` quando entram na viewport.
 * Se o navegador não tiver IntersectionObserver, tudo aparece imediatamente.
 *
 * O gatilho é o topo do bloco passar da parte de baixo da tela (e não uma
 * porcentagem do bloco visível): numa seção mais alta que várias telas — comum
 * no celular — a porcentagem nunca seria alcançada e o conteúdo ficaria invisível.
 */
export function useReveal<T extends HTMLElement>(selector = ':scope > *') {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    root.classList.add('reveal-root');
    const targets = Array.from(root.querySelectorAll<HTMLElement>(selector));
    if (!targets.length) return;

    const showAll = () => targets.forEach((element) => element.classList.add('is-visible'));

    if (typeof IntersectionObserver !== 'function' || prefersReducedMotion()) {
      showAll();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0, rootMargin: '0px 0px -12% 0px' }
    );

    targets.forEach((element) => observer.observe(element));
    // Imprimir ou salvar a página mostra tudo, mesmo o que ainda não passou pela tela.
    window.addEventListener('beforeprint', showAll);
    return () => {
      observer.disconnect();
      window.removeEventListener('beforeprint', showAll);
    };
  }, [selector]);

  return ref;
}

/** Blocos cinza com brilho, exibidos enquanto os dados reais não chegam. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />;
}
