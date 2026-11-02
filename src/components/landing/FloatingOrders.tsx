import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { prefersReducedMotion } from '../motion';

type Tone = 'new' | 'cook' | 'go';

/** x/y: posição no hero (%). d: profundidade (0.4 = longe, 1 = perto) — define tamanho, desfoque e parallax. */
const ORDERS: {
  id: string;
  item: string;
  price: string;
  status: string;
  tone: Tone;
  x: number;
  y: number;
  d: number;
  delay: number;
}[] = [
  {
    id: '#1843',
    item: '2 × Smash da casa',
    price: 'R$ 74',
    status: 'Novo',
    tone: 'new',
    x: 55,
    y: 9,
    d: 0.9,
    delay: 0.5
  },
  {
    id: '#1841',
    item: 'Pizza calabresa',
    price: 'R$ 52',
    status: 'No forno',
    tone: 'cook',
    x: 84,
    y: 5,
    d: 0.45,
    delay: 1.1
  },
  {
    id: '#1839',
    item: 'Combo família',
    price: 'R$ 118',
    status: 'A caminho',
    tone: 'go',
    x: 47,
    y: 82,
    d: 0.55,
    delay: 1.6
  },
  { id: '#1845', item: '1 × Açaí 500 ml', price: 'R$ 21', status: 'Novo', tone: 'new', x: 80, y: 80, d: 1, delay: 2.1 },
  {
    id: '#1840',
    item: 'Marmita executiva',
    price: 'R$ 29',
    status: 'Pronto',
    tone: 'go',
    x: 64,
    y: 90,
    d: 0.4,
    delay: 2.6
  }
];

/**
 * Pedidos "chegando" em camadas de profundidade diferente, atrás do hero.
 * Mouse e rolagem deslocam cada camada por uma distância proporcional à profundidade
 * (só transform). Fica por trás do conteúdo e não recebe cliques.
 */
export function FloatingOrders() {
  const layer = useRef<HTMLDivElement>(null);

  // Parallax do mouse: uma variável por eixo no contêiner, lida por todos os cartões.
  useEffect(() => {
    const element = layer.current;
    const hero = element?.parentElement;
    if (!element || !hero || typeof window.matchMedia !== 'function') return;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    let frame = 0;
    let next = { x: 0, y: 0 };

    const apply = () => {
      frame = 0;
      element.style.setProperty('--px', next.x.toFixed(3));
      element.style.setProperty('--py', next.y.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !fine.matches || prefersReducedMotion()) return;
      const box = hero.getBoundingClientRect();
      next = {
        x: ((event.clientX - box.left) / box.width - 0.5) * 2,
        y: ((event.clientY - box.top) / box.height - 0.5) * 2
      };
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      next = { x: 0, y: 0 };
      if (!frame) frame = requestAnimationFrame(apply);
    };

    hero.addEventListener('pointermove', onMove);
    hero.addEventListener('pointerleave', onLeave);
    return () => {
      hero.removeEventListener('pointermove', onMove);
      hero.removeEventListener('pointerleave', onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="floating-orders" ref={layer} aria-hidden="true">
      {ORDERS.map((order) => (
        <div
          key={order.id}
          className="fo"
          style={
            { left: `${order.x}%`, top: `${order.y}%`, '--d': order.d, '--delay': `${order.delay}s` } as CSSProperties
          }
        >
          <div className="fo-scroll">
            <div className={`fo-card is-${order.tone}`}>
              <div>
                <b>Pedido {order.id}</b>
                <em>{order.status}</em>
              </div>
              <p>{order.item}</p>
              <small>{order.price}</small>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
