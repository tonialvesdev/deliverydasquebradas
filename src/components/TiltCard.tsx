import { useEffect, useRef } from 'react';
import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { prefersReducedMotion } from './motion';

/** Só vale com mouse de verdade: no toque não existe "passar o mouse". */
const FINE_POINTER = '(hover: hover) and (pointer: fine)';

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Inclinação 3D leve que segue o mouse, com um brilho acompanhando o cursor.
 * O hook só escreve variáveis CSS (--tilt-x, --tilt-y, --mx, --my) uma vez por quadro;
 * o desenho (transform, brilho e volta suave) fica no CSS de `.tilt-card`.
 * Desligado em toque e com movimento reduzido.
 */
export function useTilt<T extends HTMLElement>(max = 7) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof window.matchMedia !== 'function') return;

    let frame = 0;
    let point: { x: number; y: number } | null = null;

    const apply = () => {
      frame = 0;
      if (!point) return;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const px = clamp01((point.x - box.left) / box.width);
      const py = clamp01((point.y - box.top) / box.height);
      element.style.setProperty('--tilt-y', `${((px - 0.5) * 2 * max).toFixed(2)}deg`);
      element.style.setProperty('--tilt-x', `${((0.5 - py) * 2 * max).toFixed(2)}deg`);
      element.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      element.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !window.matchMedia(FINE_POINTER).matches || prefersReducedMotion()) return;
      point = { x: event.clientX, y: event.clientY };
      element.classList.add('is-tilting');
      if (!frame) frame = requestAnimationFrame(apply);
    };

    // Ao sair, as variáveis somem e o CSS devolve o cartão ao lugar com uma transição suave.
    const reset = () => {
      point = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      element.classList.remove('is-tilting');
      // --mx/--my ficam onde estavam: o brilho some sem saltar para o centro.
      ['--tilt-x', '--tilt-y'].forEach((name) => element.style.removeProperty(name));
    };

    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerleave', reset);
    return () => {
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerleave', reset);
      reset();
    };
  }, [max]);

  return ref;
}

type TiltCardProps = HTMLAttributes<HTMLElement> & { as?: ElementType; max?: number; children?: ReactNode };

/** Cartão com inclinação que segue o mouse. `as` troca a tag (article, section…). */
export function TiltCard({ as: Tag = 'div', max = 7, className = '', children, ...props }: TiltCardProps) {
  const ref = useTilt<HTMLElement>(max);
  return (
    <Tag ref={ref} className={`tilt-card ${className}`.trim()} {...props}>
      {children}
    </Tag>
  );
}
