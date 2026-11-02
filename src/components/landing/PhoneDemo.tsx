import { useEffect, useRef, useState } from 'react';
import { ProductArt } from '../ProductArt';
import { prefersReducedMotion } from '../motion';

const SCREENS = ['Cardápio', 'Carrinho', 'Pedido confirmado'];
const INTERVAL = 3000;

const MENU = [
  { name: 'Smash da casa', text: 'Pão brioche, 2 carnes e cheddar', price: 'R$ 32,00', category: 'Lanches' },
  { name: 'Combo casal', text: '2 smash, batata e 2 refris', price: 'R$ 79,90', category: 'Combos' },
  { name: 'Suco de laranja', text: 'Natural, 500 ml', price: 'R$ 9,00', category: 'Bebidas' }
];

/**
 * Celular em 3D com o cardápio digital. A tela troca sozinha (cardápio, carrinho,
 * pedido confirmado) enquanto estiver visível; fora da tela tudo pausa. Com movimento
 * reduzido fica só a primeira tela, sem giro e sem troca automática.
 */
export function PhoneDemo() {
  const stage = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    if (typeof IntersectionObserver !== 'function') {
      setLive(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setLive(entry.isIntersecting), { threshold: 0.25 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!live || prefersReducedMotion()) return;
    const timer = window.setInterval(() => setStep((current) => (current + 1) % SCREENS.length), INTERVAL);
    return () => window.clearInterval(timer);
  }, [live]);

  const view = (index: number) => `phone-view${step === index ? ' is-active' : ''}`;

  return (
    <div className="phone-stage" ref={stage} data-live={live}>
      <div className="phone" aria-hidden="true">
        <div className="phone-body">
          <div className="phone-screen">
            <span className="phone-notch" />

            <div className={view(0)}>
              <header>
                <strong>Burger da Casa</strong>
                <em>Aberto · 30–40 min</em>
              </header>
              <nav>
                {['Lanches', 'Combos', 'Bebidas'].map((label, index) => (
                  <span key={label} className={index === 0 ? 'is-on' : ''}>
                    {label}
                  </span>
                ))}
              </nav>
              <ul>
                {MENU.map((item) => (
                  <li key={item.name}>
                    <span className="phone-art">
                      <ProductArt category={item.category} name={item.name} />
                    </span>
                    <span>
                      <b>{item.name}</b>
                      <small>{item.text}</small>
                      <strong>{item.price}</strong>
                    </span>
                    <i>+</i>
                  </li>
                ))}
              </ul>
              <footer>
                <span>Ver carrinho · 3 itens</span>
                <b>R$ 73,00</b>
              </footer>
            </div>

            <div className={view(1)}>
              <header>
                <strong>Seu pedido</strong>
                <em>Entrega · 35 min</em>
              </header>
              <ul>
                {[MENU[0], MENU[2]].map((item, index) => (
                  <li key={item.name}>
                    <span className="phone-art">
                      <ProductArt category={item.category} name={item.name} />
                    </span>
                    <span>
                      <b>{item.name}</b>
                      <small>{item.price}</small>
                    </span>
                    <em className="phone-qty">− {index === 0 ? 2 : 1} +</em>
                  </li>
                ))}
              </ul>
              <dl>
                <div>
                  <dt>Subtotal</dt>
                  <dd>R$ 73,00</dd>
                </div>
                <div>
                  <dt>Entrega</dt>
                  <dd>R$ 6,00</dd>
                </div>
                <div className="is-total">
                  <dt>Total</dt>
                  <dd>R$ 79,00</dd>
                </div>
              </dl>
              <p className="phone-pay">Pix · pague na entrega</p>
              <footer className="is-button">
                <span>Finalizar pedido</span>
              </footer>
            </div>

            <div className={`${view(2)} is-done`}>
              <svg viewBox="0 0 64 64">
                <circle cx="32" cy="32" r="28" />
                <path d="m20 33 8 8 16-17" />
              </svg>
              <strong>Pedido confirmado!</strong>
              <small>#1847 · Pix aprovado</small>
              <ol>
                <li className="is-ok">Recebido</li>
                <li className="is-now">Em preparo</li>
                <li>A caminho</li>
                <li>Entregue</li>
              </ol>
              <p>Chega em 35–45 min</p>
            </div>
          </div>
        </div>
      </div>
      <div className="phone-shadow" aria-hidden="true" />
      <div className="phone-dots" role="group" aria-label="Telas do cardápio digital">
        {SCREENS.map((label, index) => (
          <button
            key={label}
            type="button"
            className={step === index ? 'is-on' : ''}
            aria-pressed={step === index}
            onClick={() => setStep(index)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
