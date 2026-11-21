import { useEffect, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { linkConsultor } from '../config/empresa';
import { IllustrativeTag } from '../components/ui';
import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { TiltCard } from '../components/TiltCard';
import { FloatingOrders } from '../components/landing/FloatingOrders';
import { PanelMockup } from '../components/landing/PanelMockup';
import { LandingHeader } from '../components/landing/LandingHeader';
import { LandingPlans } from '../components/landing/LandingPlans';
import { PhoneDemo } from '../components/landing/PhoneDemo';
import { useReveal } from '../components/motion';
import { smoothScrollTo } from '../utils/scroll';
import { AgentAvatar } from './dashboard/Avatars';
import type { AgentId } from '../types';

/** Equipe de IA na página inicial: foto (a mesma do painel), especialidade e se já está disponível. */
const agents: { id: AgentId; name: string; area: string; ready: boolean }[] = [
  { id: 'leo', name: 'Leo', area: 'vendas e ticket', ready: true },
  { id: 'lia', name: 'Lia', area: 'criativos', ready: true },
  { id: 'bruno', name: 'Bruno', area: 'financeiro', ready: true },
  { id: 'bia', name: 'Bia', area: 'marketing', ready: false },
  { id: 'nina', name: 'Nina', area: 'fidelização', ready: false },
  { id: 'max', name: 'Max', area: 'tráfego pago', ready: false },
  { id: 'dante', name: 'Dante', area: 'gestão', ready: false }
];
const areas = ['Marketing', 'Ticket médio', 'Vendas', 'Fidelização', 'Tráfego', 'Oferta'];
const areaScores = [74, 62, 80, 48, 70, 76];
const features: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'cart',
    title: 'Cardápio digital',
    text: 'Link próprio para o cliente pedir pelo celular, com pagamento e acompanhamento.'
  },
  { icon: 'receipt', title: 'PDV e caixa', text: 'Balcão, mesas e fechamento de caixa conferido, online ou offline.' },
  {
    icon: 'flame',
    title: 'Cozinha em tempo real',
    text: 'Pedidos novos aparecem na hora, em colunas, com aviso sonoro.'
  },
  {
    icon: 'scooter',
    title: 'Entregas e rota',
    text: 'Link para o entregador, mapa e o botão "Entreguei" no celular dele.'
  },
  {
    icon: 'users',
    title: 'CRM e campanhas',
    text: 'Segmente clientes e dispare campanhas para quem pode voltar a pedir.'
  },
  { icon: 'bot', title: 'Atendente de IA', text: 'Responde no WhatsApp, tira dúvidas do cardápio e já anota o pedido.' }
];

export function Landing() {
  // Cada seção direta de <main> entra com um fade leve quando aparece na tela.
  const mainRef = useReveal<HTMLElement>(':scope > section');
  // Vindo da página de download por um link do menu (/#sistema): rola até a seção pedida.
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const quadro = requestAnimationFrame(() => smoothScrollTo(hash.slice(1), 80, false));
    return () => cancelAnimationFrame(quadro);
  }, [hash]);
  const goto = (id: string) => (event: React.MouseEvent) => {
    event.preventDefault();
    smoothScrollTo(id, 80);
  };

  return (
    <>
      <LandingHeader naInicial />
      <main ref={mainRef}>
        <section className="hero">
          <FloatingOrders />
          <div className="hero-copy">
            <p className="eyebrow">Inteligência para delivery</p>
            <h1>Seu time de IA para vender mais no delivery.</h1>
            <p>
              O MaisPedidos analisa seu negócio, encontra seus principais gargalos e mostra onde você pode aumentar
              pedidos, ticket médio e recompra.
            </p>
            <div className="actions">
              <a className="button" href={linkConsultor()} target="_blank" rel="noopener noreferrer">
                Falar com um consultor
              </a>
              <a className="button secondary" href="#como-funciona" onClick={goto('como-funciona')}>
                Conhecer o MaisPedidos
              </a>
            </div>
          </div>
          <div className="hero-station" aria-label="Prévia do diagnóstico do delivery">
            <div className="station-topline">
              <span>Central de pedidos</span>
              <IllustrativeTag />
            </div>
            <div className="station-grid">
              <div className="hero-score">
                <small>Delivery score</small>
                <strong>
                  67<span>/100</span>
                </strong>
                <b>Boa base</b>
                <div className="score-orbit" aria-hidden="true">
                  <i />
                </div>
              </div>
              <div className="order-ticket">
                <div>
                  <span>Pedido #1842</span>
                  <b>em preparo</b>
                </div>
                <p>2 × Smash da casa</p>
                <p>1 × Batata crocante</p>
                <small>
                  Ticket <strong>R$ 74</strong>
                </small>
              </div>
              <div className="station-insight">
                <span>Oportunidade detectada</span>
                <p>Clientes que já compraram podem gerar sua próxima onda de pedidos.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="sistema" className="section showcase">
          <p className="eyebrow">O sistema por dentro</p>
          <h2>Do pedido à entrega, tudo num painel só.</h2>
          <p className="showcase-lead">
            Cardápio, caixa, cozinha, entregas e clientes conversam entre si. Você acompanha cada pedido sem trocar de
            tela.
          </p>
          <PanelMockup />
          <div className="features">
            {features.map((feature) => (
              <TiltCard as="article" key={feature.title} className="feature">
                <span className="feature-icon">
                  <Icon name={feature.icon} />
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </TiltCard>
            ))}
          </div>
        </section>

        <section id="cardapio" className="section phone-section">
          <div className="phone-copy">
            <p className="eyebrow">Cardápio digital</p>
            <h2>Seu cliente pede em poucos toques.</h2>
            <p>
              Do cardápio ao pedido confirmado, o caminho é curto: ele escolhe, revisa o carrinho e paga. Você recebe na
              hora no painel.
            </p>
            <ul>
              <li>Link e QR Code com a cara da sua loja</li>
              <li>Pix, cartão e dinheiro na entrega</li>
              <li>Acompanhamento do pedido pelo cliente</li>
            </ul>
            <a
              className="button"
              href={linkConsultor('Olá! Vim pelo site e quero o cardápio digital do MaisPedidos.')}
              target="_blank"
              rel="noopener noreferrer"
            >
              Quero meu cardápio
            </a>
          </div>
          <div className="phone-demo-with-tag">
            <IllustrativeTag />
            <PhoneDemo />
          </div>
        </section>

        <section id="como-funciona" className="section">
          <p className="eyebrow">Simples e direto</p>
          <h2>Entenda onde agir primeiro.</h2>
          <div className="three">
            <article>
              <i>01</i>
              <h3>Conte sobre seu delivery</h3>
              <p>Dados rápidos sobre vendas, canais e seus objetivos.</p>
            </article>
            <article>
              <i>02</i>
              <h3>Receba seu diagnóstico</h3>
              <p>Um score claro revela o que está segurando o crescimento.</p>
            </article>
            <article>
              <i>03</i>
              <h3>Execute melhores ações</h3>
              <p>Recomendações práticas feitas para o momento do negócio.</p>
            </article>
          </div>
        </section>

        <section id="diagnostico" className="section band">
          <div>
            <p className="eyebrow">Diagnóstico do delivery</p>
            <h2>Dados do negócio transformados em direção.</h2>
            <p>Analisamos ticket médio, volume de pedidos, investimento, canais, oferta e potencial de recompra.</p>
          </div>
          <div className="analysis-list">
            <IllustrativeTag />
            {areas.map((item, i) => (
              <div key={item}>
                <span>{item}</span>
                <b>{areaScores[i]}</b>
              </div>
            ))}
          </div>
        </section>

        <section className="section">
          <p className="eyebrow">Equipe em formação</p>
          <h2>Agentes que vão crescer com o seu delivery.</h2>
          <div className="agents">
            {agents.map((agent) => (
              <article key={agent.id}>
                <AgentAvatar id={agent.id} />
                <h3>{agent.name}</h3>
                <p>Especialista em {agent.area}.</p>
                <small className={agent.ready ? 'is-ready' : undefined}>
                  {agent.ready ? 'Disponível' : 'Em desenvolvimento'}
                </small>
              </article>
            ))}
          </div>
        </section>

        <LandingPlans />

        {/* Preto fixo para o texto do botão limão: inline para o tema escuro (gerado a partir do CSS) não inverter. */}
        <section className="final-cta" style={{ '--cta-ink': '#0f0f0f' } as CSSProperties}>
          <h2>
            O próximo pedido melhor pode começar <em>agora.</em>
          </h2>
          <a className="button" href={linkConsultor()} target="_blank" rel="noopener noreferrer">
            Falar com um consultor
          </a>
          <p className="final-cta-download">
            Já é cliente? <Link to="/download">Baixe o sistema</Link>
          </p>
        </section>
      </main>
    </>
  );
}
