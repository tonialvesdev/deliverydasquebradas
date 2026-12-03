/**
 * O lado da imagem nas telas de entrada. Cada app tem a sua cara:
 * - gestor (lojista): o balcão, com a comanda impressa que todo lojista conhece e o caminho do pedido;
 * - Central (equipe): a sala de controle, com o mapa da rede (lojas e entregadores nos bairros).
 * Os dados são de exemplo e não mudam: é uma ilustração, não um painel.
 */

const ETAPAS = ['Novo', 'Em preparo', 'Pronto', 'Em rota', 'Entregue'];
const ETAPA_ATUAL = 1;

export function VitrineDoGestor() {
  return (
    <section className="entrada-vitrine" aria-label="Como o gestor de pedidos funciona">
      <div className="entrada-vitrine-texto">
        <h2>Do pedido novo ao entregue, no mesmo balcão.</h2>
        <p>
          O gestor de pedidos do Delivery das Quebradas: aceite, preparo, entrega e cardápio da sua loja, numa tela só.
        </p>
      </div>
      <div className="entrada-balcao" aria-hidden="true">
        <article className="entrada-comanda">
          <header>
            <span>Pedido</span>
            <strong>#2047</strong>
          </header>
          <p className="entrada-comanda-cliente">
            Marina, Taquara
            <small>Entrega, 19:42</small>
          </p>
          <ul>
            <li>
              <span>2 X-Burguer da casa</span>
              <b>51,80</b>
            </li>
            <li>
              <span>1 Batata média</span>
              <b>14,90</b>
            </li>
            <li>
              <span>1 Guaraná 2 L</span>
              <b>12,00</b>
            </li>
            <li className="is-taxa">
              <span>Taxa de entrega</span>
              <b>6,00</b>
            </li>
          </ul>
          <footer>
            <span>Total</span>
            <strong>R$ 84,70</strong>
            <small>Pago no Pix</small>
          </footer>
        </article>
        <ol className="entrada-caminho">
          {ETAPAS.map((etapa, posicao) => (
            <li key={etapa} className={posicao < ETAPA_ATUAL ? 'is-feito' : posicao === ETAPA_ATUAL ? 'is-agora' : ''}>
              {etapa}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Lojas (vermelho) e entregadores online (amarelo) num pedaço da Zona Oeste. */
const LOJAS: [number, number][] = [
  [148, 214],
  [312, 168],
  [402, 342],
  [226, 404],
  [488, 222]
];
const ENTREGADORES: [number, number][] = [
  [184, 262],
  [262, 182],
  [352, 254],
  [428, 300],
  [292, 376],
  [196, 452],
  [520, 286],
  [372, 430]
];

export function VitrineDaCentral() {
  return (
    <section className="entrada-vitrine" aria-label="O que a Central DDQ acompanha">
      <div className="entrada-vitrine-texto">
        <h2>A rede inteira numa tela.</h2>
        <p>
          Lojas, entregadores, chamados e a saúde do sistema, para a equipe do Delivery das Quebradas acompanhar e
          decidir.
        </p>
      </div>
      <figure className="entrada-mapa" aria-hidden="true">
        <svg viewBox="0 0 640 520" role="presentation">
          <defs>
            <pattern id="entrada-quadra" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M32 0H0V32" fill="none" stroke="#2a231c" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="640" height="520" fill="url(#entrada-quadra)" />
          <path d="M-10 236 C140 214 260 196 650 150" stroke="#3a3027" strokeWidth="16" fill="none" />
          <path
            d="M-10 236 C140 214 260 196 650 150"
            stroke="#e8571c"
            strokeOpacity=".55"
            strokeWidth="4"
            fill="none"
          />
          <path d="M210 -10 L250 530" stroke="#3a3027" strokeWidth="10" />
          <path d="M440 -10 L410 530" stroke="#3a3027" strokeWidth="10" />
          <path d="M-10 390 C200 372 380 410 650 380" stroke="#3a3027" strokeWidth="8" fill="none" />
          <path d="M80 -10 C110 160 70 300 120 530" stroke="#2f271f" strokeWidth="6" fill="none" />
          <path d="M560 -10 C530 200 600 320 560 530" stroke="#2f271f" strokeWidth="6" fill="none" />
          <g className="entrada-mapa-bairros">
            <text x="96" y="182">
              Curicica
            </text>
            <text x="300" y="120">
              Taquara
            </text>
            <text x="468" y="196">
              Freguesia
            </text>
            <text x="300" y="474">
              Pechincha
            </text>
          </g>
          <circle cx="352" cy="254" r="58" className="entrada-mapa-calor" />
          {LOJAS.map(([x, y]) => (
            <rect key={`l${x}`} x={x - 7} y={y - 7} width="14" height="14" rx="3" className="entrada-mapa-loja" />
          ))}
          {ENTREGADORES.map(([x, y], posicao) => (
            <circle
              key={`e${x}`}
              cx={x}
              cy={y}
              r="6"
              className="entrada-mapa-entregador"
              style={{ animationDelay: `${posicao * 0.4}s` }}
            />
          ))}
        </svg>
        <figcaption>
          <span className="is-loja">Lojas</span>
          <span className="is-entregador">Entregadores online</span>
          <span className="is-calor">Mais pedidos agora</span>
        </figcaption>
      </figure>
    </section>
  );
}
