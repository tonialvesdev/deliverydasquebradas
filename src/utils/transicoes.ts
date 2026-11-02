import { useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { prefersReducedMotion } from '../components/motion';

/**
 * Transições do sistema: troca de tela, diálogos, listas que se reorganizam e o
 * "voo" de um item até o carrinho. Tudo usa só transform/opacity e desliga com
 * "reduzir movimento" do sistema operacional.
 */

/** Mola suave (leve passada do ponto e volta). Navegador sem `linear()` usa a curva de sempre. */
export const SPRING =
  typeof CSS !== 'undefined' && CSS.supports?.('animation-timing-function', 'linear(0, 1)')
    ? 'linear(0, .06 3%, .22 7%, .6 15%, .86 23%, 1.02 33%, 1.045 40%, 1.025 50%, 1.005 62%, 1)'
    : 'cubic-bezier(.2,.8,.2,1)';
export const EASE_OUT = 'cubic-bezier(.16,1,.3,1)';

const canAnimate = () =>
  typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function' && !prefersReducedMotion();

type ViewTransition = { ready: Promise<void>; finished: Promise<void>; updateCallbackDone: Promise<void> };
type ViewTransitionDocument = Document & { startViewTransition?: (update: () => void) => ViewTransition };

let viewTransitionRunning = false;

/**
 * Aplica uma mudança de estado com a View Transitions API (o navegador fotografa
 * antes e depois e anima entre os dois). Sem suporte ou com movimento reduzido,
 * só aplica a mudança. `className` fica no <html> durante a transição, para o CSS
 * escolher a animação; `afterUpdate` roda com a tela nova já desenhada (para nomear
 * o elemento de destino de uma transição compartilhada).
 */
export function withViewTransition(
  update: () => void,
  className?: string,
  afterUpdate?: () => void
): ViewTransition | null {
  const doc = document as ViewTransitionDocument;
  if (!doc.startViewTransition || !canAnimate() || viewTransitionRunning) {
    update();
    return null;
  }
  const root = document.documentElement;
  if (className) root.classList.add(className);
  viewTransitionRunning = true;
  const transition = doc.startViewTransition(() => {
    flushSync(update);
    afterUpdate?.();
  });
  const done = () => {
    viewTransitionRunning = false;
    if (className) root.classList.remove(className);
  };
  transition.finished.then(done, done);
  // Transição pulada pelo navegador (aba em segundo plano, outra transição) rejeita `ready`:
  // não é erro do sistema e não deve chegar ao monitor de erros como "promessa sem tratamento".
  transition.ready.catch(() => undefined);
  transition.updateCallbackDone.catch(() => undefined);
  return transition;
}

/** Entrada de uma tela nova: os filhos diretos sobem 10px e aparecem. */
export function animateViewEntrance(container: HTMLElement | null, skip = ':not(.plan-banner)') {
  if (!container || !canAnimate()) return;
  container.querySelectorAll<HTMLElement>(`:scope > ${skip}`).forEach((child, index) => {
    child.animate(
      [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' }
      ],
      { duration: 300, delay: Math.min(index, 3) * 30, easing: EASE_OUT, fill: 'backwards' }
    );
  });
}

/**
 * Faz uma cópia do elemento "voar" em arco até o destino (ex.: foto do produto até
 * o carrinho). O destino é procurado depois de o React desenhar, porque ele pode
 * ainda não existir (o carrinho aparece com o primeiro item).
 */
export function flyTo(source: Element | null, targetSelector: string, onLand?: (target: HTMLElement) => void) {
  if (!source || !canAnimate()) return;
  const from = source.getBoundingClientRect();
  if (!from.width || !from.height) return;
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  // A foto pode estar nomeada para uma View Transition: nome repetido faria o navegador pular a próxima.
  ghost.style.viewTransitionName = '';
  ghost.classList.add('motion-fly-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`
  });
  document.body.appendChild(ghost);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(targetSelector);
      if (!target) {
        ghost.remove();
        return;
      }
      const to = target.getBoundingClientRect();
      const scale = Math.max(0.12, Math.min(to.width / from.width, to.height / from.height));
      const dx = to.left + to.width / 2 - (from.left + from.width / 2);
      const dy = to.top + to.height / 2 - (from.top + from.height / 2);
      const lift = Math.min(140, Math.abs(dy) * 0.35 + 40);
      const animation = ghost.animate(
        [
          { transform: 'translate(0,0) scale(1)', opacity: 1, borderRadius: '16px' },
          {
            transform: `translate(${dx * 0.45}px,${dy * 0.45 - lift}px) scale(${(1 + scale) / 2})`,
            opacity: 1,
            offset: 0.45
          },
          { transform: `translate(${dx}px,${dy}px) scale(${scale})`, opacity: 0.35, borderRadius: '50%' }
        ],
        { duration: 640, easing: 'cubic-bezier(.45,.05,.35,1)' }
      );
      const land = () => {
        ghost.remove();
        target.animate([{ scale: '1' }, { scale: '1.28' }, { scale: '1' }], { duration: 380, easing: SPRING });
        onLand?.(target);
      };
      animation.onfinish = land;
      animation.oncancel = () => ghost.remove();
    })
  );
}

/**
 * Listas que se reorganizam (técnica FLIP): os itens marcados com `data-flip`
 * deslizam da posição antiga até a nova em vez de pular. Itens novos chamam
 * `onEnter` (para a animação de chegada). As posições usam offsetTop/offsetLeft,
 * que não mudam com a rolagem.
 *
 * Só anima quando a lista mudou (entrou, saiu ou trocou de ordem algum item): um
 * render que não mexe na lista (relógio do PDV, janela redimensionada antes) só
 * atualiza as posições guardadas, sem fazer nada deslizar.
 */
export function useFlip(ref: RefObject<HTMLElement | null>, onEnter?: (element: HTMLElement) => void) {
  const positions = useRef<Map<string, { top: number; left: number }> | null>(null);
  const signature = useRef('');
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const elements = [...root.querySelectorAll<HTMLElement>('[data-flip]')];
    const keys = elements.map((element) => element.dataset.flip!).join('|');
    const changed = keys !== signature.current;
    signature.current = keys;
    const animate = changed && canAnimate();
    const previous = positions.current;
    const next = new Map<string, { top: number; left: number }>();
    elements.forEach((element) => {
      const key = element.dataset.flip!;
      // Escondido (coluna inativa do PDV no celular): sem posição; ao aparecer, conta como entrada.
      if (!element.offsetParent) return;
      const position = { top: element.offsetTop, left: element.offsetLeft };
      next.set(key, position);
      if (!previous || !animate) return;
      const before = previous.get(key);
      if (!before) {
        onEnter?.(element);
        return;
      }
      const dx = before.left - position.left;
      const dy = before.top - position.top;
      if ((dx || dy) && Math.abs(dy) < 1500 && Math.abs(dx) < 1500) {
        element.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], {
          duration: 320,
          easing: EASE_OUT
        });
      }
    });
    positions.current = next;
  });
}

let pointer = { x: 0, y: 0, at: 0 };

/**
 * Diálogos (role="dialog" com aria-modal) abrem a partir do ponto clicado, com o
 * fundo escurecendo. Vale para todos os modais do sistema, sem mexer em cada um.
 */
export function installDialogMotion() {
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  window.addEventListener(
    'pointerdown',
    (event) => {
      pointer = { x: event.clientX, y: event.clientY, at: performance.now() };
    },
    { capture: true, passive: true }
  );
  const enter = (dialog: HTMLElement, added: HTMLElement) => {
    if (!canAnimate() || viewTransitionRunning) return;
    const rect = dialog.getBoundingClientRect();
    if (!rect.width) return;
    // Folha que sobe de baixo (celular): desliza; nos outros, cresce a partir do clique.
    const sheet = rect.bottom >= window.innerHeight - 2 && rect.width >= window.innerWidth - 2;
    const recent = performance.now() - pointer.at < 1200;
    const originX = recent ? Math.min(Math.max(pointer.x - rect.left, 0), rect.width) : rect.width / 2;
    const originY = recent ? Math.min(Math.max(pointer.y - rect.top, 0), rect.height) : rect.height / 2;
    dialog.animate(
      sheet
        ? [
            { transform: 'translateY(48px)', opacity: 0.4 },
            { transform: 'none', opacity: 1 }
          ]
        : [
            { transform: 'scale(.9)', opacity: 0, transformOrigin: `${originX}px ${originY}px` },
            { transform: 'none', opacity: 1, transformOrigin: `${originX}px ${originY}px` }
          ],
      { duration: sheet ? 340 : 300, easing: SPRING }
    );
    if (added !== dialog) added.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
  };
  new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        const dialog = node.matches('[role="dialog"][aria-modal="true"]')
          ? node
          : node.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
        if (dialog) enter(dialog, node);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
}
