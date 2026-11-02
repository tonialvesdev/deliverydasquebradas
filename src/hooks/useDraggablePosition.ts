import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

export type Position = { x: number; y: number };

/** Distância mínima (px) para um toque virar arrasto; abaixo disso continua sendo um clique. */
const DRAG_THRESHOLD = 5;
const KEY_STEP = 16;
const EDGE_MARGIN = 6;

/** Mantém o elemento inteiro dentro da janela. */
export function clampPosition(
  position: Position,
  size: { width: number; height: number },
  viewport: { width: number; height: number }
): Position {
  const maxX = Math.max(EDGE_MARGIN, viewport.width - size.width - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, viewport.height - size.height - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, position.x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, position.y), maxY)
  };
}

function readStored(key: string): Position | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Partial<Position> | null;
    return parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.y) ? { x: parsed.x!, y: parsed.y! } : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, position: Position | null) {
  try {
    if (position) window.localStorage.setItem(key, JSON.stringify(position));
    else window.localStorage.removeItem(key);
  } catch {
    /* sem armazenamento: a posição vale só até recarregar */
  }
}

/**
 * Deixa um botão arrastável (mouse, toque e teclado), lembrando onde foi solto.
 *
 * `position` é null enquanto o usuário nunca moveu o elemento: nesse caso vale a
 * posição padrão do CSS. O arrasto é no próprio botão, mas só começa depois de
 * DRAG_THRESHOLD px, então um clique comum continua funcionando; `wasDragged`
 * permite ao onClick ignorar o clique que termina um arrasto.
 */
export function useDraggablePosition(storageKey: string, element: React.RefObject<HTMLElement>) {
  const [position, setPosition] = useState<Position | null>(() => readStored(storageKey));
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);

  const clamp = useCallback(
    (next: Position): Position => {
      const box = element.current?.getBoundingClientRect();
      return clampPosition(
        next,
        { width: box?.width ?? 40, height: box?.height ?? 40 },
        { width: window.innerWidth, height: window.innerHeight }
      );
    },
    [element]
  );

  const commit = useCallback(
    (next: Position | null) => {
      setPosition(next);
      writeStored(storageKey, next);
    },
    [storageKey]
  );

  // Se a janela diminuir, traz o ícone de volta para a área visível.
  useEffect(() => {
    if (!position) return;
    const onResize = () => setPosition((current) => (current ? clamp(current) : current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clamp, position]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !element.current) return;
      const box = element.current.getBoundingClientRect();
      drag.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: box.left,
        originY: box.top,
        moved: false
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [element]
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      if (!current.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!current.moved) {
        current.moved = true;
        setDragging(true);
      }
      setPosition(clamp({ x: current.originX + dx, y: current.originY + dy }));
    },
    [clamp]
  );

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      drag.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
      if (!current.moved) return;
      setDragging(false);
      suppressClick.current = true;
      // O click que fecha o arrasto vem logo em seguida; depois disso o botão volta ao normal.
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 0);
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      commit(clamp({ x: current.originX + dx, y: current.originY + dy }));
    },
    [clamp, commit]
  );

  /** Shift + setas movem o ícone sem mouse. */
  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!event.shiftKey || !element.current) return;
      const delta: Record<string, Position> = {
        ArrowLeft: { x: -KEY_STEP, y: 0 },
        ArrowRight: { x: KEY_STEP, y: 0 },
        ArrowUp: { x: 0, y: -KEY_STEP },
        ArrowDown: { x: 0, y: KEY_STEP }
      };
      const step = delta[event.key];
      if (!step) return;
      event.preventDefault();
      const box = element.current.getBoundingClientRect();
      commit(clamp({ x: (position?.x ?? box.left) + step.x, y: (position?.y ?? box.top) + step.y }));
    },
    [clamp, commit, element, position]
  );

  return {
    position,
    dragging,
    wasDragged: () => suppressClick.current,
    reset: () => commit(null),
    handlers: { onPointerDown, onPointerMove, onPointerUp: finishDrag, onPointerCancel: finishDrag, onKeyDown }
  };
}
