import { useEffect, type MouseEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/space-grotesk';
import { linkConsultor } from '../config/empresa';
import { ThemeToggle } from '../components/ThemeToggle';
import { IconeCategoria } from '../components/marketplace/IconesMk';
import { prefersReducedMotion } from '../components/motion';
import './landing-ddq.css';

const VANTAGENS = [
  { titulo: 'Paga do seu jeito', texto: 'Pix, cartão ou dinheiro na entrega, com troco.' },
  { titulo: 'Taxa antes de pedir', texto: 'Informe o endereço e veja quem entrega aí e quanto custa. Sem surpresa.' },
  { titulo: 'Fale com a loja', texto: 'Chat com a loja durante o pedido, direto na tela de acompanhamento.' },
  { titulo: 'Nota de verdade', texto: 'Só avalia quem pediu. Você vê a média antes de escolher.' },
  { titulo: 'Agende ou retire', texto: 'Peça agora, deixe marcado pra depois ou passe na loja e economize a taxa.' },
  { titulo: 'O dinheiro fica no bairro', texto: 'Você pede das lojas da sua região e fortalece quem é daqui.' }
];

const PASSOS = [
  {
    titulo: 'Escolha a loja',
    texto: 'Veja quem está aberto perto de você, o tempo, a taxa de entrega e a nota de quem já pediu.'
  },
  {
    titulo: 'A loja prepara',
    texto: 'Adicionais, observação e pagamento do seu jeito. A loja recebe na hora e começa o preparo.'
  },
  {
    titulo: 'O pedido chega até você',
    texto: 'Status ao vivo do preparo à entrega, com o entregador no mapa. Chegou? Dê sua nota.'
  }
];

const PARA_LOJAS = [
  'Sua loja na vitrine do app, com nota e o cardápio completo, de fotos a complementos',
  'Gestor de pedidos: novos, em preparo, prontos, em rota e finalizados, com o pedido aberto ao lado',
  'Entregas no mapa, com a posição ao vivo de quem está levando, ou entregadores da rede DDQ',
  'Tela da cozinha, impressão automática da comanda e tempo de preparo calculado pelo seu histórico',
  'Chat com o cliente durante o pedido e pedidos do iFood no mesmo gestor, se você vincular a loja'
];

const DUVIDAS = [
  {
    pergunta: 'Preciso baixar algum aplicativo para pedir?',
    resposta:
      'Não. Dá para pedir pelo navegador do celular ou do computador. No Android, se preferir, baixe o app do cliente aqui na página.'
  },
  {
    pergunta: 'Preciso criar uma conta?',
    resposta:
      'Sim. Para pedir, crie sua conta com e-mail e celular (ou entre com o Google). Assim seus pedidos e endereços ficam guardados.'
  },
  {
    pergunta: 'Quanto custa a entrega?',
    resposta:
      'Cada loja define a sua taxa por região. Informe o endereço no app e a taxa de cada loja aparece antes de você pedir.'
  },
  {
    pergunta: 'Como acompanho o meu pedido?',
    resposta:
      'Depois de pedir, você vê cada etapa na tela, conversa com a loja pelo chat e, quando sai para entrega, vê o entregador no mapa.'
  },
  {
    pergunta: 'Tenho uma loja. Quanto custa para vender no app?',
    resposta: 'Você paga uma comissão sobre os pedidos que vierem pela vitrine do app. Fale com a gente para combinar.'
  },
  {
    pergunta: 'Como viro entregador da rede?',
    resposta:
      'Baixe o app do entregador, faça o cadastro com seus documentos e aguarde a aprovação. As corridas da região chegam no seu celular.'
  }
];

/** Ícones de linha da página (traço herdado da cor do texto). */
const ICONES = {
  pedir: 'M6 7h12l-1 13H7zM9 7a3 3 0 0 1 6 0',
  loja: 'M4 9 5 4h14l1 5M4 9v11h16V9M4 9h16M9 20v-6h6v6',
  moto: 'M6 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM9 17h6l3-6h-4l-2-4H9M14 7h3',
  celular: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  computador: 'M4 5h16v11H4zM9 20h6M12 16v4',
  seta: 'M7 17 17 7M9 7h8v8',
  mapa: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  check: 'm5 12.5 4.2 4.2L19 7'
} as const;

function Icone({ nome, tamanho = 22 }: { nome: keyof typeof ICONES; tamanho?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={tamanho}
      height={tamanho}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONES[nome]} />
    </svg>
  );
}

function irPara(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/** Link de âncora que rola suave sem trocar a rota. */
function Ancora({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  return (
    <a
      href={`#${id}`}
      className={className}
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        irPara(id);
      }}
    >
      {children}
    </a>
  );
}

function Marca() {
  return (
    <>
      <img className="ld-logo" src="/logo-icone.png" alt="" width={40} height={40} />
      <span>
        Delivery <b>das Quebradas</b>
      </span>
    </>
  );
}

/**
 * Página inicial do Delivery das Quebradas: para quem pede, para quem tem loja e para quem entrega. Tema claro e
 * escuro pelos tokens de landing-ddq.css; o botão principal leva ao app (/pedir).
 */
export function Landing() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const quadro = requestAnimationFrame(() => irPara(hash.slice(1)));
    return () => cancelAnimationFrame(quadro);
  }, [hash]);

  useEffect(() => {
    document.title = 'Delivery das Quebradas · O delivery da sua quebrada';
  }, []);

  return (
    <div className="ld">
      <header className="ld-wrap ld-nav">
        <Link className="ld-brand" to="/" aria-label="Delivery das Quebradas, início">
          <Marca />
        </Link>
        <nav className="ld-navlinks" aria-label="Seções">
          <Ancora id="sobre">A plataforma</Ancora>
          <Ancora id="como-funciona">Como funciona</Ancora>
          <Ancora id="lojas">Para lojas</Ancora>
          <Ancora id="downloads">Aplicativos</Ancora>
        </nav>
        <div className="ld-navfim">
          <ThemeToggle />
          <Link className="ld-btn primary ld-navcta" to="/pedir">
            Pedir agora
          </Link>
        </div>
      </header>

      <main>
        <section className="ld-wrap ld-hero" id="inicio" aria-labelledby="lp-titulo">
          <div className="ld-hero-copy">
            <p className="ld-eyebrow">
              <span className="ld-dot" aria-hidden="true" /> O delivery da sua quebrada
            </p>
            <h1 id="lp-titulo" tabIndex={-1}>
              Comida boa da quebrada, <span className="ld-accent">na sua porta.</span>
            </h1>
            <p className="ld-lead">
              Lanche, pizza, açaí, marmita e muito mais das lojas do seu bairro. Você escolhe, paga do seu jeito e
              acompanha o pedido até chegar.
            </p>
            <div className="ld-actions">
              <Link className="ld-btn primary" to="/pedir">
                Pedir agora
              </Link>
              <Ancora id="lojas" className="ld-btn secondary">
                Tenho uma loja
              </Ancora>
            </div>
            <p className="ld-micro">No celular, no computador ou no app para Android.</p>
          </div>

          <div className="ld-visual" role="img" aria-label="Ilustração do app do cliente no celular">
            <div className="ld-glow" />
            <div className="ld-phone">
              <div className="ld-notch" />
              <div className="ld-apphead">
                <span>
                  Delivery <b>DDQ</b>
                </span>
                <small>
                  <Icone nome="mapa" tamanho={11} /> Sua quebrada
                </small>
              </div>
              <div className="ld-search">Busque loja ou prato</div>
              <div className="ld-promo">
                <b>A quebrada tem sabor</b>
                <span>As lojas do seu bairro, num lugar só</span>
              </div>
              <div className="ld-foodrow">
                {(['lanches', 'pizza', 'acai', 'marmita'] as const).map((id) => (
                  <div key={id} className="ld-food">
                    <IconeCategoria id={id} tamanho={24} />
                  </div>
                ))}
              </div>
              <div className="ld-foodlabel">
                <span>Lanches</span>
                <span>Pizza</span>
                <span>Açaí</span>
                <span>Marmita</span>
              </div>
              <div className="ld-mini">
                <div className="ld-mini-thumb">
                  <IconeCategoria id="lanches" tamanho={20} />
                </div>
                <div>
                  <b>Lanchonete do bairro</b>
                  <small>★ 4,8 · 25–35 min · Grátis</small>
                </div>
              </div>
              <div className="ld-mini">
                <div className="ld-mini-thumb">
                  <IconeCategoria id="pizza" tamanho={20} />
                </div>
                <div>
                  <b>Pizzaria da esquina</b>
                  <small>★ 4,9 · 35–45 min · R$ 5,00</small>
                </div>
              </div>
            </div>
            <div className="ld-float one">
              <Icone nome="moto" />
              <span>
                <strong>Entregador no mapa</strong>
                <small>Acompanhe até a porta</small>
              </span>
            </div>
            <div className="ld-float two">
              <Icone nome="mapa" />
              <span>
                <strong>Lojas pertinho</strong>
                <small>O dinheiro fica no bairro</small>
              </span>
            </div>
          </div>
        </section>

        <div className="ld-strip">
          <div className="ld-wrap ld-stripin">
            <span>
              <b>Para quem pede</b> · praticidade no dia a dia
            </span>
            <span>
              <b>Para quem vende</b> · vitrine e sistema de pedidos
            </span>
            <span>
              <b>Para quem entrega</b> · corridas da sua região
            </span>
          </div>
        </div>

        <section id="sobre" className="ld-wrap ld-section" aria-labelledby="ld-sobre-titulo">
          <div className="ld-sectionhead">
            <p className="ld-eyebrow">Uma plataforma, três apps</p>
            <h2 id="ld-sobre-titulo">O delivery funciona melhor quando todo mundo ganha.</h2>
            <p>
              O Delivery das Quebradas conecta quem pede, as lojas do bairro e os entregadores da região, num sistema
              feito para a realidade do comércio local.
            </p>
          </div>
          <div className="ld-cards">
            <article className="ld-card">
              <div className="ld-cardicon">
                <Icone nome="pedir" />
              </div>
              <h3>Peça com facilidade</h3>
              <p>Encontre as lojas que entregam no seu endereço, monte o pedido e acompanhe a entrega num lugar só.</p>
            </article>
            <article className="ld-card">
              <div className="ld-cardicon">
                <Icone nome="loja" />
              </div>
              <h3>Venda mais</h3>
              <p>Sua loja na vitrine do app e o sistema completo para receber, preparar e entregar os pedidos.</p>
            </article>
            <article className="ld-card">
              <div className="ld-cardicon">
                <Icone nome="moto" />
              </div>
              <h3>Faça entregas</h3>
              <p>As corridas da região chegam no seu celular, com o endereço, a rota no mapa e o valor a receber.</p>
            </article>
          </div>
          <ul className="ld-vantagens" aria-label="Por que pedir aqui">
            {VANTAGENS.map((item) => (
              <li key={item.titulo}>
                <span className="ld-check">
                  <Icone nome="check" tamanho={16} />
                </span>
                <span>
                  <b>{item.titulo}</b>
                  {item.texto}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="ld-how" id="como-funciona" aria-labelledby="ld-como-titulo">
          <div className="ld-wrap ld-section">
            <div className="ld-sectionhead">
              <p className="ld-eyebrow">Simples do começo ao fim</p>
              <h2 id="ld-como-titulo">Do pedido à entrega, sem complicação.</h2>
              <p>Três passos entre a fome e a campainha.</p>
            </div>
            <ol className="ld-steps">
              {PASSOS.map((passo, indice) => (
                <li key={passo.titulo} className="ld-step">
                  <div className="ld-stepnum">{String(indice + 1).padStart(2, '0')}</div>
                  <h3>{passo.titulo}</h3>
                  <p>{passo.texto}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="lojas" className="ld-wrap ld-section" aria-labelledby="ld-lojas-titulo">
          <div className="ld-lojas">
            <div>
              <p className="ld-eyebrow">Para lojas</p>
              <h2 id="ld-lojas-titulo">Venda mais com o Delivery das Quebradas.</h2>
              <p>
                Entre na vitrine do app e ganhe, junto, o sistema completo para tocar o delivery: do pedido à entrega,
                num painel só.
              </p>
              <div className="ld-actions">
                <a className="ld-btn primary" href={linkConsultor('inicio')}>
                  Quero vender no app
                </a>
                <Link className="ld-btn secondary" to="/download">
                  Baixar o sistema da loja
                </Link>
              </div>
            </div>
            <ul className="ld-lista">
              {PARA_LOJAS.map((item) => (
                <li key={item}>
                  <span className="ld-check">
                    <Icone nome="check" tamanho={16} />
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="downloads" className="ld-wrap ld-section" aria-labelledby="ld-downloads-titulo">
          <div className="ld-downloadbox">
            <div>
              <p className="ld-eyebrow">
                <span className="ld-dot" aria-hidden="true" /> Baixe ou acesse
              </p>
              <h2 id="ld-downloads-titulo">Tem um app para cada parte dessa conexão.</h2>
              <p>
                No Android, baixe os apps aqui mesmo. No iPhone ou no computador, abra pelo navegador: é o mesmo app.
              </p>
            </div>
            <div className="ld-downloadlinks">
              <a className="ld-downloadlink" href="/downloads/cliente/cliente-ddq.apk" download>
                <img src="/cliente-96.png?v=2" alt="" width={40} height={40} />
                <span>
                  <b>App do cliente</b>
                  <small>Encontre lojas e faça seus pedidos · Android</small>
                </span>
                <span className="ld-arrow">
                  <Icone nome="seta" tamanho={18} />
                </span>
              </a>
              <Link className="ld-downloadlink" to="/download">
                <span className="ld-dl-icon">
                  <Icone nome="computador" />
                </span>
                <span>
                  <b>Sistema da loja</b>
                  <small>Gestor de pedidos, cardápio e entregas · Windows</small>
                </span>
                <span className="ld-arrow">
                  <Icone nome="seta" tamanho={18} />
                </span>
              </Link>
              <a className="ld-downloadlink" href="/downloads/entregador/entregador-ddq.apk" download>
                <img src="/entregador-192.png" alt="" width={40} height={40} />
                <span>
                  <b>App do entregador</b>
                  <small>Cadastro e corridas da rede DDQ · Android</small>
                </span>
                <span className="ld-arrow">
                  <Icone nome="seta" tamanho={18} />
                </span>
              </a>
              <p className="ld-downloadweb">
                Sem Android? <Link to="/pedir">Pedir pelo site</Link> ·{' '}
                <a href="/entregador">App do entregador no navegador</a>
              </p>
            </div>
          </div>
        </section>

        <section id="duvidas" className="ld-wrap ld-section ld-faqsec" aria-labelledby="ld-duvidas-titulo">
          <div className="ld-sectionhead">
            <p className="ld-eyebrow">Dúvidas</p>
            <h2 id="ld-duvidas-titulo">Perguntas frequentes</h2>
          </div>
          <div className="ld-faq">
            {DUVIDAS.map((item) => (
              <details key={item.pergunta}>
                <summary>{item.pergunta}</summary>
                <p>{item.resposta}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="ld-footer">
        <div className="ld-wrap ld-foot">
          <Link className="ld-brand" to="/" aria-label="Delivery das Quebradas, início">
            <Marca />
          </Link>
          <span>© {new Date().getFullYear()} Delivery das Quebradas. Todos os direitos reservados.</span>
          <nav className="ld-footlinks" aria-label="Links">
            <Link to="/pedir">Pedir</Link>
            <a href={linkConsultor('inicio')}>Contato</a>
            <Link to="/termos">Termos de uso</Link>
            <Link to="/privacidade">Privacidade</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
