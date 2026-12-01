import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { linkConsultor } from '../config/empresa';
import { formatPlanPrice, PLAN_CATALOG, TRAFFIC_PLAN, TRIAL_DAYS } from '../config/planos';
import { LandingHeader, irParaSecao } from '../components/landing/LandingHeader';
import { CENAS, type Cena } from '../components/landing/CenasSistema';
import { LogoCompleto } from '../components/LogoSimbolo';
import { prefersReducedMotion } from '../components/motion';
import './landing-nova.css';

const mensagemPlano = (nome: string) => `Olá! Vim pelo site e quero contratar o plano ${nome} do Delivery das Quebradas.`;

/** Título da abertura, palavra por palavra; "vender mais" ganha o marca-texto. */
const TITULO: (string | string[])[] = ['Seu', 'time', 'de', 'IA', 'para', ['vender', 'mais'], 'no', 'delivery.'];

function Titulo() {
  let i = 0;
  const palavra = (texto: string) => (
    <span key={`${texto}-${i}`} className="lp-w" style={{ '--i': i++ } as CSSProperties}>
      {texto}
    </span>
  );
  return (
    <h1 id="lp-titulo" tabIndex={-1} aria-label="Seu time de IA para vender mais no delivery.">
      {TITULO.map((parte, k) =>
        Array.isArray(parte) ? (
          <span key={k} aria-hidden="true">
            {/* O espaço depois do trecho marcado fica fora do marca-texto. */}
            <span className="lp-hl">
              {parte.map((p, j) => (
                <span key={p}>
                  {palavra(p)}
                  {j < parte.length - 1 ? ' ' : ''}
                </span>
              ))}
            </span>{' '}
          </span>
        ) : (
          <span key={k} aria-hidden="true">
            {palavra(parte)}{' '}
          </span>
        )
      )}
    </h1>
  );
}

const Check = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="m5 12.5 4.2 4.2L19 7" />
  </svg>
);

/** Uma cena do sistema: aparece pronta; a animação dentro da janela roda quando ela chega na tela. */
function LinhaCena({
  cena,
  posicao,
  total,
  onVisivel
}: {
  cena: Cena;
  posicao: number;
  total: number;
  onVisivel: () => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver !== 'function') {
      setVisivel(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada.isIntersecting) return;
        setVisivel(true);
        onVisivel();
      },
      { threshold: 0.35 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onVisivel]);
  const dois = (n: number) => String(n).padStart(2, '0');
  return (
    <article ref={ref} id={cena.id} className={`lp-row-scene${visivel ? ' on' : ''}`}>
      <div className="lp-copy-row">
        <span className="lp-count">
          {dois(posicao)} / {dois(total)}
        </span>
        <h3 data-titulo="">{cena.titulo}</h3>
        <p>{cena.texto}</p>
      </div>
      <div className="lp-win">
        <div className="lp-win-bar">
          <i />
          <i />
          <i />
          <span>{cena.janela}</span>
        </div>
        <div className="lp-scenes">
          <div className={`lp-scene${visivel ? ' on' : ''}`}>{cena.conteudo(visivel)}</div>
        </div>
        <span className="lp-tag">Cena ilustrativa</span>
      </div>
    </article>
  );
}

/**
 * Página inicial (aprovada em 2026-11-26): abertura que se monta sozinha, as cenas do sistema uma embaixo da outra
 * (rolagem normal, nada prende o visitante), planos e o final. As cenas são ilustrativas.
 */
export function Landing() {
  const raiz = useRef<HTMLDivElement | null>(null);
  const brilho = useRef<HTMLDivElement | null>(null);

  // Vindo de outra página por um link do menu (/#planos): rola até a seção pedida.
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const quadro = requestAnimationFrame(() => irParaSecao(hash.slice(1)));
    return () => cancelAnimationFrame(quadro);
  }, [hash]);

  // Títulos, planos e o final entram suaves quando aparecem (sem movimento reduzido, aparecem na hora).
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
      { threshold: 0.2 }
    );
    alvos.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const tingir = (cena: Cena, k: number) => () => {
    raiz.current?.style.setProperty('--tint', cena.tom);
    brilho.current?.style.setProperty(
      '--gx',
      ['75%', '80%', '60%', '70%', '80%', '65%', '75%', '70%', '60%'][k] ?? '70%'
    );
    brilho.current?.style.setProperty(
      '--gy',
      ['35%', '55%', '40%', '60%', '45%', '35%', '55%', '40%', '50%'][k] ?? '45%'
    );
  };
  const [aoVer] = useState(() => CENAS.map((cena, k) => tingir(cena, k)));

  return (
    <div className="lp" ref={raiz}>
      <div className="lp-glow" ref={brilho} aria-hidden="true" />
      <div className="lp-dots" aria-hidden="true" />
      <LandingHeader naInicial />

      <main>
        <section className="lp-hero" aria-labelledby="lp-titulo">
          <div className="lp-hero-inner">
            <LogoCompleto className="lp-mark lp-mark-completo" />
            <p className="lp-kicker">Inteligência para delivery</p>
            <Titulo />
            <p className="lp-lead">
              O Delivery das Quebradas analisa seu negócio, encontra seus principais gargalos e mostra onde você pode aumentar
              pedidos, ticket médio e recompra.
            </p>
            <div className="lp-actions">
              <a className="lp-btn" href={linkConsultor()} target="_blank" rel="noopener noreferrer">
                Falar com um consultor
              </a>
              <a
                className="lp-btn ghost"
                href="#sistema"
                onClick={(event) => {
                  event.preventDefault();
                  irParaSecao('sistema');
                }}
              >
                Conhecer o Delivery das Quebradas
              </a>
            </div>
          </div>
          <div className="lp-cue" aria-hidden="true">
            Role para ver o sistema
            <i />
          </div>
        </section>

        <section className="lp-intro-film lp-reveal" id="sistema">
          <p className="k">O sistema por dentro</p>
          <h2 data-titulo="">Do pedido à entrega, tudo num painel só.</h2>
          <p className="l">Cada parte do Delivery das Quebradas, funcionando.</p>
        </section>

        <section className="lp-rows" aria-label="O sistema em cenas">
          {CENAS.map((cena, k) => (
            <LinhaCena key={cena.titulo} cena={cena} posicao={k + 1} total={CENAS.length} onVisivel={aoVer[k]} />
          ))}
        </section>

        <section className="lp-plans" id="planos">
          <p className="lp-k lp-reveal">Planos</p>
          <h2 className="lp-reveal" data-titulo="">
            Escolha o plano do seu delivery.
          </h2>
          <p className="lp-plans-lead lp-reveal">
            Sem fidelidade: troque de plano quando quiser. Contas novas testam o plano CRM por {TRIAL_DAYS} dias.
          </p>
          <div className="lp-plan-grid">
            {PLAN_CATALOG.map((plano, i) => (
              <article
                key={plano.id}
                className={`lp-plan lp-reveal${plano.recommended ? ' is-rec' : ''}`}
                style={{ '--d': `${i * 120}ms` } as CSSProperties}
              >
                {plano.recommended && <em className="lp-plan-badge">Recomendado</em>}
                <h3>{plano.name}</h3>
                <p className="lp-plan-tag">{plano.tagline}</p>
                <p className="lp-plan-price">
                  {formatPlanPrice(plano.price)}
                  <small>/mês</small>
                </p>
                <ul>
                  {plano.highlights.map((item) => (
                    <li key={item}>
                      <Check />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <a
                  className={`lp-plan-cta${plano.recommended ? ' is-primary' : ''}`}
                  href={linkConsultor(mensagemPlano(plano.name))}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Quero este plano
                </a>
              </article>
            ))}
          </div>
          <div className="lp-traffic lp-reveal">
            <div>
              <p className="lp-k lime">Serviço à parte</p>
              <h3>{TRAFFIC_PLAN.name}</h3>
              <p className="lp-plan-tag">{TRAFFIC_PLAN.tagline}</p>
              <ul>
                {TRAFFIC_PLAN.highlights.map((item) => (
                  <li key={item}>
                    <Check />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="lp-note">{TRAFFIC_PLAN.note}</p>
            </div>
            <aside>
              <span className="lp-off">
                <s aria-label={`De ${formatPlanPrice(TRAFFIC_PLAN.fullPrice)}`}>
                  {formatPlanPrice(TRAFFIC_PLAN.fullPrice)}
                </s>
                <em>50% off</em>
              </span>
              <p className="lp-plan-price">
                {formatPlanPrice(TRAFFIC_PLAN.price)}
                <small>/mês</small>
              </p>
              <small className="lp-plus">+ verba dos anúncios</small>
              <a
                className="lp-plan-cta is-primary"
                href={linkConsultor('Olá! Vim pelo site e quero saber da gestão de tráfego pago do Delivery das Quebradas.')}
                target="_blank"
                rel="noopener noreferrer"
              >
                Quero falar com a equipe
              </a>
            </aside>
          </div>
        </section>

        <section className="lp-after" id="fim">
          <h2 className="lp-reveal" data-titulo="">
            O próximo pedido melhor pode começar agora.
          </h2>
          <a className="lp-btn lp-reveal" href={linkConsultor()} target="_blank" rel="noopener noreferrer">
            Falar com um consultor
          </a>
          <p className="lp-reveal">
            Já é cliente?{' '}
            <Link className="lp-dl" to="/download">
              Baixe o sistema
            </Link>
          </p>
        </section>
      </main>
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
