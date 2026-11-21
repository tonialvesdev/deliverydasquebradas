import { formatPlanPrice, PLAN_CATALOG, TRAFFIC_PLAN, TRIAL_DAYS } from '../../config/planos';
import { linkConsultor } from '../../config/empresa';

const mensagemPlano = (nome: string) => `Olá! Vim pelo site e quero contratar o plano ${nome} do MaisPedidos.`;

/**
 * Planos e preços na página inicial. Os valores vêm de src/config/planos.ts (o mesmo lugar da tela
 * de planos do painel), então mudar um preço lá muda aqui. Cada botão abre o WhatsApp do consultor.
 */
export function LandingPlans() {
  return (
    <section id="planos" className="section landing-plans">
      <p className="eyebrow">Planos</p>
      <h2>Escolha o plano do seu delivery.</h2>
      <p className="landing-plans-lead">
        Sem fidelidade: troque de plano quando quiser. Contas novas testam o plano CRM por {TRIAL_DAYS} dias.
      </p>

      <div className="pricing-grid">
        {PLAN_CATALOG.map((plan) => (
          <article key={plan.id} className={`pricing-card${plan.recommended ? ' is-recommended' : ''}`}>
            {plan.recommended && <em className="pricing-badge">Recomendado</em>}
            <h3>{plan.name}</h3>
            <p className="pricing-tagline">{plan.tagline}</p>
            <strong className="pricing-price">
              {formatPlanPrice(plan.price)}
              <small>/mês</small>
            </strong>
            <ul>
              {plan.highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <a
              className={`pricing-cta${plan.recommended ? ' is-primary' : ''}`}
              href={linkConsultor(mensagemPlano(plan.name))}
              target="_blank"
              rel="noopener noreferrer"
            >
              Quero este plano
            </a>
          </article>
        ))}
      </div>

      <div className="pricing-traffic">
        <div>
          <p className="eyebrow">Serviço à parte</p>
          <h3>{TRAFFIC_PLAN.name}</h3>
          <p className="pricing-tagline">{TRAFFIC_PLAN.tagline}</p>
          <ul>
            {TRAFFIC_PLAN.highlights.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="pricing-note">{TRAFFIC_PLAN.note}</p>
        </div>
        <aside>
          <span className="pricing-off">
            <s aria-label={`De ${formatPlanPrice(TRAFFIC_PLAN.fullPrice)}`}>
              {formatPlanPrice(TRAFFIC_PLAN.fullPrice)}
            </s>
            <em>50% off</em>
          </span>
          <strong className="pricing-price">
            {formatPlanPrice(TRAFFIC_PLAN.price)}
            <small>/mês</small>
          </strong>
          <small>+ verba dos anúncios</small>
          <a
            className="pricing-cta is-primary"
            href={linkConsultor('Olá! Vim pelo site e quero saber da gestão de tráfego pago do MaisPedidos.')}
            target="_blank"
            rel="noopener noreferrer"
          >
            Quero falar com a equipe
          </a>
        </aside>
      </div>
    </section>
  );
}
