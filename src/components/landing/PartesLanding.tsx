import type { MouseEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/space-grotesk';
import { linkConsultor } from '../../config/empresa';
import { ThemeToggle } from '../ThemeToggle';
import { prefersReducedMotion } from '../motion';
import '../../pages/landing-ddq.css';

/** Topo, rodapé e ícones da página inicial nova, também usados na página de download. */

const ICONES = {
  pedir: 'M6 7h12l-1 13H7zM9 7a3 3 0 0 1 6 0',
  loja: 'M4 9 5 4h14l1 5M4 9v11h16V9M4 9h16M9 20v-6h6v6',
  moto: 'M6 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 14a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM9 17h6l3-6h-4l-2-4H9M14 7h3',
  celular: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  computador: 'M4 5h16v11H4zM9 20h6M12 16v4',
  seta: 'M7 17 17 7M9 7h8v8',
  mapa: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  check: 'm5 12.5 4.2 4.2L19 7',
  baixar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  pix: 'M12 3 21 12l-9 9-9-9zM8.5 12h7'
} as const;

export type NomeIconeLd = keyof typeof ICONES;

export function IconeLd({ nome, tamanho = 22 }: { nome: NomeIconeLd; tamanho?: number }) {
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

export function irPara(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/** Link para uma seção da página inicial: rola suave nela; de outra página, vai para /#secao. */
export function Ancora({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const navegar = useNavigate();
  return (
    <a
      href={`/#${id}`}
      className={className}
      onClick={(event: MouseEvent) => {
        event.preventDefault();
        if (window.location.pathname === '/' && document.getElementById(id)) irPara(id);
        else navegar(`/#${id}`);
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

export function TopoLanding() {
  return (
    <header className="ld-wrap ld-nav">
      <Link className="ld-brand" to="/" aria-label="Delivery das Quebradas, início">
        <Marca />
      </Link>
      <nav className="ld-navlinks" aria-label="Seções">
        <Ancora id="sobre">A plataforma</Ancora>
        <Ancora id="como-funciona">Como funciona</Ancora>
        <Ancora id="lojas">Para lojas</Ancora>
        <Link to="/download">Aplicativos</Link>
      </nav>
      <div className="ld-navfim">
        <Link className="ld-btn secondary ld-navent" to="/download?app=entregador">
          <IconeLd nome="moto" tamanho={18} />
          <span>Quer ser entregador?</span>
        </Link>
        <ThemeToggle />
        <Link className="ld-btn primary ld-navcta" to="/pedir">
          Pedir agora
        </Link>
      </div>
    </header>
  );
}

export function RodapeLanding() {
  return (
    <footer className="ld-footer">
      <div className="ld-wrap ld-foot">
        <Link className="ld-brand" to="/" aria-label="Delivery das Quebradas, início">
          <Marca />
        </Link>
        <span>© {new Date().getFullYear()} Delivery das Quebradas. Todos os direitos reservados.</span>
        <nav className="ld-footlinks" aria-label="Links">
          <Link to="/pedir">Pedir</Link>
          <Link to="/download">Aplicativos</Link>
          <a href={linkConsultor('inicio')}>Contato</a>
          <Link to="/termos">Termos de uso</Link>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
      </div>
    </footer>
  );
}
