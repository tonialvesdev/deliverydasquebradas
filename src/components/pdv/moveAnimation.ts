import { flushSync } from 'react-dom';
import type { OrderStage } from './types';

/**
 * Move o cartão do pedido de uma coluna para a próxima com uma animação: clona o
 * cartão, aplica a mudança de estado e faz o clone "voar" até a nova posição.
 *
 * `apply` troca o pedido de etapa no estado. Sem o cartão na tela (ex.: vindo da
 * tela de detalhe) ou com movimento reduzido, só aplica a mudança, sem animar.
 */
export function moveOrderCard(
  id: number,
  from: OrderStage,
  apply: () => void,
  setIsAnimating: (animating: boolean) => void
) {
  const source = document.querySelector<HTMLElement>(`[data-pdv-order="${id}"]`);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!source || reduceMotion) {
    apply();
    return;
  }

  document.querySelectorAll('.pdv-moving-order').forEach((card) => card.remove());
  const sourceRect = source.getBoundingClientRect();
  const movingCard = source.cloneNode(true) as HTMLElement;
  movingCard.classList.add('pdv-moving-order', `from-${from}`);
  movingCard.setAttribute('aria-hidden', 'true');
  // A cópia que voa não é o pedido: sem os marcadores, ninguém (nem a busca do destino) confunde as duas.
  movingCard.removeAttribute('data-pdv-order');
  movingCard.removeAttribute('data-flip');
  Object.assign(movingCard.style, {
    left: `${sourceRect.left}px`,
    top: `${sourceRect.top}px`,
    width: `${sourceRect.width}px`,
    height: `${sourceRect.height}px`
  });
  document.body.appendChild(movingCard);
  flushSync(() => {
    setIsAnimating(true);
    apply();
  });

  window.requestAnimationFrame(() => {
    const destination = document.querySelector<HTMLElement>(`[data-pdv-order="${id}"]`);
    if (!destination) {
      movingCard.remove();
      setIsAnimating(false);
      return;
    }
    destination.closest<HTMLElement>('.pdv-order-list, .gestor-lista')?.scrollTo({ top: 0 });
    const destinationRect = destination.getBoundingClientRect();
    destination.style.visibility = 'hidden';
    const animation = movingCard.animate(
      [
        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
        {
          transform: `translate3d(${destinationRect.left - sourceRect.left}px,${destinationRect.top - sourceRect.top}px,0) scale(${destinationRect.width / sourceRect.width},${destinationRect.height / sourceRect.height})`,
          opacity: 0.96
        }
      ],
      { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }
    );
    animation.finished.finally(() => {
      movingCard.remove();
      destination.style.visibility = '';
      setIsAnimating(false);
      destination.animate(
        [
          { opacity: 0.55, transform: 'scale(.98)' },
          { opacity: 1, transform: 'scale(1)' }
        ],
        { duration: 180 }
      );
    });
  });
}
