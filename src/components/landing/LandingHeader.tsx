import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { linkConsultor } from '../../config/empresa';
import { prefersReducedMotion } from '../motion';
import { ThemeToggle } from '../ThemeToggle';
import { LogoSimbolo } from '../LogoSimbolo';
import '../../pages/landing-nova.css';

const secoes = [
  { id: 'sistema', label: 'O sistema' },
  { id: 'time-ia', label: 'Equipe de IA' },
  { id: 'planos', label: 'Planos' }
];
/** Altura do cabeçalho flutuante: a seção para logo abaixo dele. */
const RECUO = 96;

/** Ao chegar a uma seção pelo menu, um traço limão se desenha embaixo do título dela e some. */
function marcarTitulo(secao: HTMLElement) {
  if (prefersReducedMotion()) return;
  const titulo = secao.querySelector<HTMLElement>('[data-titulo]') ?? secao.querySelector<HTMLElement>('h2, h3');
  if (!titulo) return;
  window.setTimeout(() => {
    titulo.classList.remove('lp-chegou');
    void titulo.offsetWidth;
    titulo.classList.add('lp-chegou');
  }, 650);
  window.setTimeout(() => titulo.classList.remove('lp-chegou'), 2300);
}

/** Leva até a seção da página inicial, descontando o cabeçalho. */
export function irParaSecao(id: string) {
  const secao = document.getElementById(id);
  if (!secao) return;
  const top = secao.getBoundingClientRect().top + window.scrollY - RECUO;
  window.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  marcarTitulo(secao);
}

/**
 * Cabeçalho da página inicial e da página de download: flutua sobre a página e vira uma "pílula" ao rolar. No menu,
 * um marcador limão desliza até o link sob o mouse e, na página inicial, acompanha a seção que está na tela.
 * A página inicial é de venda: não tem "Entrar" nem "Criar conta" (quem já é cliente entra pelo app instalado).
 */
export function LandingHeader({ naInicial = false }: { naInicial?: boolean }) {
  const [pilula, setPilula] = useState(false);
  const [ativa, setAtiva] = useState<string | null>(naInicial ? null : 'download');
  const [sobMouse, setSobMouse] = useState<string | null>(null);
  const menu = useRef<HTMLElement | null>(null);
  const marcador = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const aoRolar = () => {
      setPilula(window.scrollY > 40);
      if (!naInicial) return;
      // A seção ativa é a última cujo topo já passou da metade de cima da tela.
      let atual: string | null = null;
      if (window.scrollY > 200)
        secoes.forEach((secao) => {
          const alvo = document.getElementById(secao.id);
          if (alvo && alvo.getBoundingClientRect().top < window.innerHeight * 0.45) atual = secao.id;
        });
      setAtiva(atual);
    };
    aoRolar();
    window.addEventListener('scroll', aoRolar, { passive: true });
    return () => window.removeEventListener('scroll', aoRolar);
  }, [naInicial]);

  // O marcador fica no link sob o mouse; sem mouse no menu, na seção ativa.
  const destaque = sobMouse ?? ativa;
  const posicionar = useCallback(() => {
    const pill = marcador.current;
    const link = destaque ? menu.current?.querySelector<HTMLElement>(`[data-alvo="${destaque}"]`) : null;
    if (!pill) return;
    if (!link) {
      pill.style.opacity = '0';
      return;
    }
    pill.style.opacity = '1';
    pill.style.width = `${link.offsetWidth}px`;
    pill.style.transform = `translateX(${link.offsetLeft}px)`;
  }, [destaque]);
  useEffect(() => {
    posicionar();
    window.addEventListener('resize', posicionar);
    return () => window.removeEventListener('resize', posicionar);
  }, [posicionar]);

  const propsDoLink = (id: string) => ({
    'data-alvo': id,
    className: destaque === id ? 'is-pilled' : undefined,
    onMouseEnter: () => setSobMouse(id),
    onFocus: () => setSobMouse(id),
    onBlur: () => setSobMouse(null)
  });

  return (
    <header className={`lp-top${pilula ? ' is-pill' : ''}`}>
      <Link to="/" className="lp-logo" aria-label="Delivery das Quebradas, página inicial">
        <LogoSimbolo className="lp-logo-simbolo" />
        <span>
          Delivery <b>das Quebradas</b>
        </span>
      </Link>
      <nav aria-label="Seções" ref={menu} onMouseLeave={() => setSobMouse(null)}>
        <span className="lp-nav-pill" ref={marcador} aria-hidden="true" />
        {secoes.map((secao) =>
          naInicial ? (
            <a
              key={secao.id}
              href={`#${secao.id}`}
              {...propsDoLink(secao.id)}
              onClick={(event) => {
                event.preventDefault();
                irParaSecao(secao.id);
              }}
            >
              {secao.label}
            </a>
          ) : (
            <Link key={secao.id} to={`/#${secao.id}`} {...propsDoLink(secao.id)}>
              {secao.label}
            </Link>
          )
        )}
        <Link to="/download" {...propsDoLink('download')} aria-current={naInicial ? undefined : 'page'}>
          Download
        </Link>
      </nav>
      <div className="lp-top-end">
        <a
          className="lp-btn"
          href={linkConsultor()}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Falar com um consultor no WhatsApp"
        >
          <span className="lp-long">Falar com um consultor</span>
          <span className="lp-short">Consultor</span>
        </a>
        <ThemeToggle />
      </div>
    </header>
  );
}
