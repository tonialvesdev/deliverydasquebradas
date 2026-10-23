import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import { ThemeToggle } from '../components/ThemeToggle';
import { useReveal } from '../components/motion';
import { smoothScrollTo } from '../utils/scroll';

const agents = ['Leo · Vendas e ticket', 'Bia · Marketing e conteúdo', 'Nina · Fidelização', 'Max · Tráfego pago', 'Lia · Criativos', 'Dante · Gestão', 'Bruno · Financeiro'];
const areas = ['Marketing', 'Ticket médio', 'Vendas', 'Fidelização', 'Tráfego', 'Oferta'];
const areaScores = [74, 62, 80, 48, 70, 76];

export function Landing() {
  // Cada seção direta de <main> entra com um fade leve quando aparece na tela.
  const mainRef = useReveal<HTMLElement>(':scope > section');
  const goto = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault();
    smoothScrollTo(id, 80);
  };

  return (
    <>
      <header className="landing-header">
        <Logo />
        <nav>
          <a href="#como-funciona" onClick={goto('como-funciona')}>Como funciona</a>
          <a href="#diagnostico" onClick={goto('diagnostico')}>Diagnóstico</a>
          <Link to="/login">Entrar</Link>
          <Link className="mini-cta" to="/cadastro">Começar agora</Link>
          <ThemeToggle />
        </nav>
      </header>
      <main ref={mainRef}>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">Inteligência para delivery</p>
            <h1>Seu time de IA para vender mais no delivery.</h1>
            <p>O MaisPedido AI analisa seu negócio, encontra seus principais gargalos e mostra onde você pode aumentar pedidos, ticket médio e recompra.</p>
            <div className="actions">
              <Link className="button" to="/cadastro">Fazer diagnóstico gratuito</Link>
              <a className="button secondary" href="#como-funciona" onClick={goto('como-funciona')}>Conhecer o MaisPedido AI</a>
            </div>
          </div>
          <div className="hero-station" aria-label="Prévia do diagnóstico do delivery">
            <div className="station-topline"><span>Central de pedidos</span><b><i /> ao vivo</b></div>
            <div className="station-grid">
              <div className="hero-score">
                <small>Delivery score</small>
                <strong>67<span>/100</span></strong>
                <b>Boa base</b>
                <div className="score-orbit" aria-hidden="true"><i /></div>
              </div>
              <div className="order-ticket">
                <div><span>Pedido #1842</span><b>em preparo</b></div>
                <p>2 × Smash da casa</p>
                <p>1 × Batata crocante</p>
                <small>Ticket <strong>R$ 74</strong></small>
              </div>
              <div className="station-insight">
                <span>Oportunidade detectada</span>
                <p>Clientes que já compraram podem gerar sua próxima onda de pedidos.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="como-funciona" className="section">
          <p className="eyebrow">Simples e direto</p>
          <h2>Entenda onde agir primeiro.</h2>
          <div className="three">
            <article><i>01</i><h3>Conte sobre seu delivery</h3><p>Dados rápidos sobre vendas, canais e seus objetivos.</p></article>
            <article><i>02</i><h3>Receba seu diagnóstico</h3><p>Um score claro revela o que está segurando o crescimento.</p></article>
            <article><i>03</i><h3>Execute melhores ações</h3><p>Recomendações práticas feitas para o momento do negócio.</p></article>
          </div>
        </section>

        <section id="diagnostico" className="section band">
          <div>
            <p className="eyebrow">Diagnóstico do delivery</p>
            <h2>Dados do negócio transformados em direção.</h2>
            <p>Analisamos ticket médio, volume de pedidos, investimento, canais, oferta e potencial de recompra.</p>
          </div>
          <div className="analysis-list">
            {areas.map((item, i) => (
              <div key={item}><span>{item}</span><b>{areaScores[i]}</b></div>
            ))}
          </div>
        </section>

        <section className="section">
          <p className="eyebrow">Equipe em formação</p>
          <h2>Agentes que vão crescer com o seu delivery.</h2>
          <div className="agents">
            {agents.map((agent) => (
              <article key={agent}>
                <span>IA</span>
                <h3>{agent.split(' · ')[0]}</h3>
                <p>Especialista em {agent.split(' · ')[1].toLowerCase()}.</p>
                <small>Disponível futuramente</small>
              </article>
            ))}
          </div>
        </section>

        <section className="final-cta">
          <h2>O próximo pedido melhor pode começar agora.</h2>
          <Link className="button" to="/cadastro">Fazer diagnóstico gratuito</Link>
        </section>
      </main>
    </>
  );
}
