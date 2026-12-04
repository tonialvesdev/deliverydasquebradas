import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { linkConsultor } from '../config/empresa';
import { LandingHeader, irParaSecao } from '../components/landing/LandingHeader';
import { LogoCompleto } from '../components/LogoSimbolo';
import { prefersReducedMotion } from '../components/motion';
import { MARKETPLACE_CATEGORIES } from '../utils/marketplace';
import './landing-nova.css';
import './landing-app.css';

const PASSOS = [
  {
    titulo: 'Escolha a loja',
    texto:
      'Veja quem está aberto, quanto custa a entrega, o tempo e a nota de quem já pediu. Filtre por categoria ou entrega grátis.'
  },
  {
    titulo: 'Monte o pedido',
    texto: 'Adicionais, observação e forma de pagamento. Quer pra mais tarde? Agende. Prefere buscar? Retire na loja.'
  },
  {
    titulo: 'Acompanhe até a porta',
    texto:
      'Status ao vivo do preparo à entrega, com o entregador no mapa. Chegou? Dê sua nota e ajude a quebrada a escolher.'
  }
];

const VANTAGENS = [
  { icone: '💸', titulo: 'Paga do seu jeito', texto: 'Pix, cartão ou dinheiro na entrega, com troco.' },
  {
    icone: '💬',
    titulo: 'Fale com a loja',
    texto: 'Chat com a loja durante o pedido, direto na tela de acompanhamento.'
  },
  { icone: '⭐', titulo: 'Nota de verdade', texto: 'Só avalia quem pediu. Você vê a média antes de escolher.' },
  {
    icone: '🕒',
    titulo: 'Agende ou retire',
    texto: 'Peça agora, deixe marcado pra depois ou passe na loja e economize a taxa.'
  },
  {
    icone: '📍',
    titulo: 'Taxa antes de pedir',
    texto: 'Informe o endereço e veja quem entrega aí e quanto custa. Sem surpresa.'
  },
  {
    icone: '🏘️',
    titulo: 'O dinheiro fica no bairro',
    texto: 'Aqui você pede das lojas da sua região e fortalece quem é daqui.'
  }
];

const PARA_LOJAS = [
  'Sua loja na vitrine do app, com nota e o cardápio completo, de fotos a complementos',
  'Gestor de pedidos: novos, em preparo, prontos, em rota e finalizados, com o pedido aberto ao lado',
  'Entregas no mapa, por entregador, com a posição ao vivo de quem está levando',
  'Esgote ou pause um item do cardápio com um toque, sem sair da tela de pedidos',
  'Termômetro da operação: atrasos e cancelamentos das últimas 2 horas, com a dica do que fazer na hora',
  'Tela da cozinha, impressão automática da comanda e tempo de preparo calculado pelo seu histórico',
  'Chat com o cliente durante o pedido, com respostas prontas, direto no gestor',
  'Pedidos do iFood no mesmo gestor, se você vincular a sua loja de lá'
];

const DUVIDAS = [
  {
    pergunta: 'Preciso baixar algum aplicativo para pedir?',
    resposta:
      'Não. O Delivery das Quebradas abre no navegador do celular. Se quiser, use "Adicionar à tela inicial" e ele fica como um app.'
  },
  {
    pergunta: 'Quanto custa a entrega?',
    resposta:
      'Cada loja define a sua taxa por região. Informe o endereço no app e a taxa de cada loja aparece antes de você pedir.'
  },
  {
    pergunta: 'Como eu pago?',
    resposta:
      'Pix, cartão ou dinheiro, de acordo com o que cada loja aceita. As formas aparecem antes de fechar o pedido.'
  },
  {
    pergunta: 'Como acompanho o meu pedido?',
    resposta:
      'Depois de pedir, você vê cada etapa na tela, conversa com a loja pelo chat e, quando sai para entrega, vê o entregador no mapa. Seus pedidos ficam em "Pedidos", no app.'
  },
  {
    pergunta: 'Tenho uma loja. Quanto custa para vender no app?',
    resposta: 'Você paga uma comissão sobre os pedidos que vierem pela vitrine do app. Fale com a gente para combinar.'
  },
  {
    pergunta: 'Meu bairro já tem lojas?',
    resposta:
      'Abra o app e informe seu endereço: aparecem as lojas que entregam aí. Estamos chegando em novos bairros toda semana.'
  }
];

const Check = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m5 12.5 4.2 4.2L19 7" />
  </svg>
);

/**
 * Página inicial do Delivery das Quebradas (marketplace de delivery): para quem pede, para quem tem loja e para
 * quem entrega. O botão principal leva ao app (/pedir).
 */
export function Landing() {
  const raiz = useRef<HTMLDivElement | null>(null);

  // Vindo de outra página por um link do menu (/#lojas): rola até a seção pedida.
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const quadro = requestAnimationFrame(() => irParaSecao(hash.slice(1)));
    return () => cancelAnimationFrame(quadro);
  }, [hash]);

  useEffect(() => {
    document.title = 'Delivery das Quebradas · O delivery da sua quebrada';
  }, []);

  // Títulos e blocos entram suaves quando aparecem (com movimento reduzido, aparecem na hora).
  useEffect(() => {
    const alvos = Array.from(raiz.current?.querySelectorAll<HTMLElement>('.lp-reveal') ?? []);
    if (typeof IntersectionObserver !== 'function' || prefersReducedMotion()) {
      alvos.forEach((el) => el.classList.add('in'));
      return;
    }
    const observer = new IntersectionObserver(
      (entradas) =>
        entradas.forEach((entrada) => {
          if (!entrada.isIntersecting) return;
          entrada.target.classList.add('in');
          observer.unobserve(entrada.target);
        }),
      // Basta encostar na tela (as últimas perguntas e o final ficavam escondidos em telas baixas).
      { threshold: 0, rootMargin: '0px 0px -40px 0px' }
    );
    alvos.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="lp la" ref={raiz}>
      <div className="lp-dots" aria-hidden="true" />
      <LandingHeader naInicial />

      <main>
        <section className="la-hero" aria-labelledby="lp-titulo">
          <div className="la-hero-texto">
            <p className="la-kicker">O delivery da sua quebrada</p>
            <h1 id="lp-titulo" tabIndex={-1}>
              Comida boa da quebrada, <span className="la-marca-texto">na sua porta.</span>
            </h1>
            <p className="la-lead">
              Lanche, pizza, açaí, marmita e muito mais das lojas do seu bairro. Você escolhe, paga do seu jeito e
              acompanha o pedido até chegar.
            </p>
            <div className="la-acoes">
              <Link className="lp-btn la-btn-grande" to="/pedir">
                Pedir agora
              </Link>
              <a
                className="lp-btn ghost la-btn-grande"
                href="#lojas"
                onClick={(event) => {
                  event.preventDefault();
                  irParaSecao('lojas');
                }}
              >
                Tenho uma loja
              </a>
            </div>
            <nav className="la-categorias" aria-label="Categorias">
              {MARKETPLACE_CATEGORIES.slice(0, 8).map((categoria) => (
                <Link key={categoria.id} to={`/pedir?categoria=${categoria.id}`}>
                  <span aria-hidden="true">{categoria.emoji}</span>
                  {categoria.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="la-hero-logo">
            <LogoCompleto className="la-logo" />
          </div>
        </section>

        <section className="la-secao" id="como-funciona" aria-labelledby="la-como-titulo">
          <p className="la-k lp-reveal">Como funciona</p>
          <h2 id="la-como-titulo" className="lp-reveal" data-titulo="">
            Do bateu a fome ao toc-toc na porta.
          </h2>
          <ol className="la-passos">
            {PASSOS.map((passo, k) => (
              <li key={passo.titulo} className="lp-reveal">
                <span className="la-num" aria-hidden="true">
                  {k + 1}
                </span>
                <h3>{passo.titulo}</h3>
                <p>{passo.texto}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="la-secao" aria-labelledby="la-vantagens-titulo">
          <p className="la-k lp-reveal">Por que pedir aqui</p>
          <h2 id="la-vantagens-titulo" className="lp-reveal">
            Feito pra quem é da quebrada.
          </h2>
          <div className="la-vantagens">
            {VANTAGENS.map((item) => (
              <article key={item.titulo} className="lp-reveal">
                <span aria-hidden="true">{item.icone}</span>
                <h3>{item.titulo}</h3>
                <p>{item.texto}</p>
              </article>
            ))}
          </div>
          <div className="la-centro lp-reveal">
            <Link className="lp-btn la-btn-grande" to="/pedir">
              Ver lojas abertas
            </Link>
          </div>
        </section>

        <section className="la-secao la-app-cliente" id="app" aria-labelledby="la-app-titulo">
          <div className="la-cartao is-cliente lp-reveal">
            <img className="la-cartao-icone is-app" src="/cliente-192.png" alt="" width={72} height={72} />
            <div>
              <p className="la-k">App do cliente</p>
              <h2 id="la-app-titulo" data-titulo="">
                Peça pelo celular ou pelo computador.
              </h2>
              <p>
                No Android, baixe o app e peça com um toque. No iPhone ou no computador, é só abrir pelo navegador: as
                lojas, a sacola e o acompanhamento são os mesmos.
              </p>
            </div>
            <div className="la-entregadores-acoes">
              <a className="lp-btn la-btn-grande" href="/downloads/cliente/cliente-ddq.apk" download>
                Baixar o app (Android)
              </a>
              <Link className="la-link-iphone" to="/pedir">
                iPhone ou computador: pedir pelo site
              </Link>
            </div>
          </div>
        </section>

        <section className="la-escuro" id="lojas" aria-labelledby="la-lojas-titulo">
          <div className="la-escuro-in">
            <div>
              <p className="la-k lp-reveal">Para lojas</p>
              <h2 id="la-lojas-titulo" className="lp-reveal" data-titulo="">
                Venda mais com o Delivery das Quebradas.
              </h2>
              <p className="la-lead lp-reveal">
                Entre na vitrine do app e ganhe, junto, o sistema completo para tocar o delivery: do pedido à entrega,
                num painel só.
              </p>
              <div className="la-acoes lp-reveal">
                <a className="lp-btn la-btn-grande" href={linkConsultor('inicio')}>
                  Quero vender no app
                </a>
                <Link className="lp-btn ghost la-btn-grande" to="/download">
                  Baixar o sistema da loja
                </Link>
              </div>
            </div>
            <ul className="la-lista lp-reveal">
              {PARA_LOJAS.map((item) => (
                <li key={item}>
                  <Check />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="la-secao la-entregadores" id="entregadores" aria-labelledby="la-entregadores-titulo">
          <div className="la-cartao lp-reveal">
            <img className="la-cartao-icone is-app" src="/entregador-192.png" alt="" width={72} height={72} />
            <div>
              <p className="la-k">Para entregadores</p>
              <h2 id="la-entregadores-titulo" data-titulo="">
                Tem moto e conhece a quebrada?
              </h2>
              <p>
                Cadastre-se no app do entregador: as lojas chamam entregadores da região e a corrida chega no seu
                celular, com o endereço, a rota no mapa e o valor a receber. No Android, baixe o app aqui mesmo; no
                iPhone, abra pelo Safari e adicione à tela de início.
              </p>
            </div>
            <div className="la-entregadores-acoes">
              <a className="lp-btn la-btn-grande" href="/downloads/entregador/entregador-ddq.apk" download>
                Baixar o app (Android)
              </a>
              <a className="la-link-iphone" href="/entregador">
                iPhone ou navegador: abrir o app
              </a>
            </div>
          </div>
        </section>

        <section className="la-secao" id="duvidas" aria-labelledby="la-duvidas-titulo">
          <p className="la-k lp-reveal">Dúvidas</p>
          <h2 id="la-duvidas-titulo" className="lp-reveal" data-titulo="">
            Perguntas frequentes
          </h2>
          <div className="la-faq">
            {DUVIDAS.map((item) => (
              <details key={item.pergunta} className="lp-reveal">
                <summary>{item.pergunta}</summary>
                <p>{item.resposta}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="la-final" aria-labelledby="la-final-titulo">
          <h2 id="la-final-titulo" className="lp-reveal">
            Bateu a fome?
          </h2>
          <p className="lp-reveal">As lojas da sua quebrada estão a um toque.</p>
          <Link className="lp-btn la-btn-grande lp-reveal" to="/pedir">
            Pedir agora
          </Link>
        </section>
      </main>

      <footer className="la-rodape">
        <span>© {new Date().getFullYear()} Delivery das Quebradas</span>
        <nav aria-label="Links">
          <Link to="/pedir">Pedir</Link>
          <Link to="/download">Sistema da loja</Link>
          <Link to="/termos">Termos de uso</Link>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
      </footer>
      <VoltarAoInicio />
    </div>
  );
}

/** Botão que acompanha a página: aparece depois da abertura e volta ao topo. */
function VoltarAoInicio() {
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const conferir = () => setVisivel(window.scrollY > window.innerHeight * 0.8);
    conferir();
    window.addEventListener('scroll', conferir, { passive: true });
    window.addEventListener('resize', conferir);
    return () => {
      window.removeEventListener('scroll', conferir);
      window.removeEventListener('resize', conferir);
    };
  }, []);
  return (
    <button
      type="button"
      className={`lp-topo${visivel ? ' is-on' : ''}`}
      aria-hidden={!visivel}
      tabIndex={visivel ? 0 : -1}
      onClick={() => {
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        document.getElementById('lp-titulo')?.focus({ preventScroll: true });
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
      </svg>
      Voltar ao início
    </button>
  );
}
