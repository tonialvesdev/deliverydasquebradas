import { Link } from 'react-router-dom';
import { linkConsultor } from '../../config/empresa';
import { smoothScrollTo } from '../../utils/scroll';
import { ThemeToggle } from '../ThemeToggle';
import { Logo } from '../ui';

const secoes = [
  { id: 'sistema', label: 'O sistema' },
  { id: 'como-funciona', label: 'Como funciona' },
  { id: 'diagnostico', label: 'Diagnóstico' },
  { id: 'planos', label: 'Planos' }
];

/**
 * Cabeçalho da página inicial e da página de download. A página inicial é de venda: não tem
 * "Entrar" nem "Criar conta". Quem já é cliente entra pelo app instalado, que abre direto no login.
 */
export function LandingHeader({ naInicial = false }: { naInicial?: boolean }) {
  const irPara = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault();
    smoothScrollTo(id, 80);
  };

  return (
    <header className="landing-header">
      <div className="landing-header-inner">
        {naInicial ? (
          <Logo />
        ) : (
          <Link to="/" className="landing-logo-link" aria-label="MaisPedidos, página inicial">
            <Logo />
          </Link>
        )}
        <nav>
          {secoes.map((secao) =>
            naInicial ? (
              <a key={secao.id} href={`#${secao.id}`} onClick={irPara(secao.id)}>
                {secao.label}
              </a>
            ) : (
              <Link key={secao.id} to={`/#${secao.id}`}>
                {secao.label}
              </Link>
            )
          )}
          <Link to="/download" aria-current={naInicial ? undefined : 'page'}>
            Download
          </Link>
          <a
            className="mini-cta"
            href={linkConsultor()}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Falar com um consultor no WhatsApp"
          >
            <span className="mini-cta-longo">Falar com um consultor</span>
            <span className="mini-cta-curto">Consultor</span>
          </a>
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}
