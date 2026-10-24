import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import { api } from '../services/api/client';
import type { AccessSummary, SubscriptionPlanId } from '../types';
import { describePlan, FEATURE_TABLE, formatPlanPrice, PLAN_CATALOG, PLAN_NAMES, planIncludes, SOFTWARE_PLANS, TRAFFIC_PLAN, TRIAL_DAYS } from '../config/planos';

const FAQ: [string, string][] = [
  ['Como funciona o pagamento?', 'Escolha o plano e toque em "Quero este plano". Nossa equipe fala com você para combinar o pagamento (Pix ou boleto) e ativa o plano assim que o pagamento for confirmado.'],
  ['Posso trocar de plano depois?', 'Sim. Você pode subir ou descer de plano quando quiser; cada plano inclui tudo do anterior.'],
  ['E se o plano vencer?', 'Os pedidos novos pelo cardápio digital e pelo PDV ficam pausados até a renovação. Nada é apagado: clientes, pedidos e cardápio continuam guardados.'],
  ['O tráfego pago inclui o CRM?', 'Não. A gestão de tráfego é um serviço da nossa equipe, separado do sistema. Ela traz clientes novos; o plano CRM ou CRM AI ajuda esses clientes a voltarem a pedir.'],
];

export function Plans() {
  const [access, setAccess] = useState<AccessSummary | null>(null);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState<SubscriptionPlanId | null>(null);

  useEffect(() => { api.access().then(({ access: summary }) => setAccess(summary)).catch(() => setNotice('Não foi possível carregar seu plano agora.')); }, []);

  const requestPlan = async (planId: SubscriptionPlanId) => {
    setSending(planId); setNotice('');
    try { setNotice((await api.requestPlan(planId)).message); } catch (error) { setNotice(error instanceof Error ? error.message : 'Não foi possível enviar seu pedido.'); }
    finally { setSending(null); }
  };

  const situation = access ? describePlan(access) : null;
  const paidPlan = access?.planStatus === 'active' ? access.plan : null;
  const trafficActive = access?.trafficStatus === 'active';

  return (
    <main className="pricing">
      <header className="pricing-top"><Logo /><Link to="/dashboard">‹ Voltar ao painel</Link></header>

      <section className="pricing-hero">
        <p className="eyebrow">Planos</p>
        <h1>Um plano para cada momento do seu delivery</h1>
        <p>Comece pelo essencial e suba quando quiser: cada plano inclui tudo do anterior. Contas novas testam o plano CRM por {TRIAL_DAYS} dias.</p>
      </section>

      {situation && <div className={`pricing-current is-${situation.tone}`}><div><small>Seu plano</small><strong>{situation.title}</strong><span>{situation.detail}</span></div></div>}
      {notice && <p className="pricing-notice" role="status">{notice}</p>}

      <div className="pricing-grid">
        {PLAN_CATALOG.map((plan) => {
          const current = paidPlan === plan.id;
          return (
            <article key={plan.id} className={`pricing-card${plan.recommended ? ' is-recommended' : ''}${current ? ' is-current' : ''}`}>
              {plan.recommended && <em className="pricing-badge">Recomendado</em>}
              <h2>{plan.name}</h2>
              <p className="pricing-tagline">{plan.tagline}</p>
              <strong className="pricing-price">{formatPlanPrice(plan.price)}<small>/mês</small></strong>
              <ul>{plan.highlights.map((item) => <li key={item}>{item}</li>)}</ul>
              <button type="button" className={plan.recommended ? 'is-primary' : ''} disabled={current || sending === plan.id} onClick={() => void requestPlan(plan.id)}>
                {current ? 'Seu plano atual' : sending === plan.id ? 'Enviando…' : 'Quero este plano'}
              </button>
            </article>
          );
        })}
      </div>

      <section className="pricing-compare" aria-label="Comparação dos planos">
        <h2>Compare os planos</h2>
        <div className="pricing-table-wrap">
          <table>
            <thead><tr><th>Recurso</th>{SOFTWARE_PLANS.map((id) => <th key={id}>{PLAN_NAMES[id]}</th>)}</tr></thead>
            {FEATURE_TABLE.map((group) => (
              <tbody key={group.group}>
                <tr className="pricing-group"><th colSpan={4}>{group.group}</th></tr>
                {group.rows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}{row.soon && <em className="pricing-soon">Em breve</em>}</td>
                    {SOFTWARE_PLANS.map((id) => <td key={id} className="pricing-check">{planIncludes(id, row.from) ? <span aria-label="Incluído">✓</span> : <span className="is-off" aria-label="Não incluído">—</span>}</td>)}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      <section className={`pricing-traffic${trafficActive ? ' is-current' : ''}`}>
        <div>
          <p className="eyebrow">Serviço à parte</p>
          <h2>{TRAFFIC_PLAN.name}</h2>
          <p className="pricing-tagline">{TRAFFIC_PLAN.tagline}</p>
          <ul>{TRAFFIC_PLAN.highlights.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="pricing-note">{TRAFFIC_PLAN.note}</p>
        </div>
        <aside>
          <strong className="pricing-price">{formatPlanPrice(TRAFFIC_PLAN.price)}<small>/mês</small></strong>
          <small>+ verba dos anúncios</small>
          <button type="button" className="is-primary" disabled={trafficActive || sending === 'traffic_management'} onClick={() => void requestPlan('traffic_management')}>
            {trafficActive ? 'Serviço ativo' : sending === 'traffic_management' ? 'Enviando…' : 'Quero falar com a equipe'}
          </button>
        </aside>
      </section>

      {access && (
        <section className="pricing-agents">
          <h2>Suas IAs</h2>
          <div>{access.agents.map((agent) => (
            <article key={agent.id} className={agent.available ? '' : 'is-locked'}>
              <strong>{agent.name}</strong>
              <span>{agent.available ? agent.access === 'advanced' ? 'Liberada' : 'Liberada (básica)' : agent.upgradeMessage}</span>
              {agent.limit !== null && <small>{agent.remaining} de {agent.limit} usos restantes este mês</small>}
            </article>
          ))}</div>
        </section>
      )}

      <section className="pricing-faq">
        <h2>Perguntas frequentes</h2>
        {FAQ.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      </section>
    </main>
  );
}
