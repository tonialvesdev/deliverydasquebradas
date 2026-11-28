import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PagarPlanoPix } from '../components/PagarPlanoPix';
import { RetornoCartao } from '../components/RetornoCartao';
import { useAppSession } from '../context/session';
import { Logo } from '../components/ui';
import { TiltCard } from '../components/TiltCard';
import { api } from '../services/api/client';
import type { AccessSummary, SubscriptionPlanId } from '../types';
import {
  describePlan,
  FEATURE_TABLE,
  formatPlanPrice,
  PIXEL_ADDON,
  PLAN_CATALOG,
  PLAN_NAMES,
  planIncludes,
  SOFTWARE_PLANS,
  TRAFFIC_PLAN,
  TRIAL_DAYS,
  type SoftwarePlanId
} from '../config/planos';

const FAQ: [string, string][] = [
  [
    'Como funciona o pagamento?',
    'Escolha o plano e toque em "Pagar agora": aparece um Pix (QR Code e copia e cola) e o plano é liberado sozinho assim que o pagamento cai. Cada pagamento vale 1 mês; perto do vencimento o painel avisa para pagar de novo.'
  ],
  [
    'Posso trocar de plano depois?',
    'Sim. Você pode subir ou descer de plano quando quiser; cada plano inclui tudo do anterior.'
  ],
  [
    'E se o plano vencer?',
    'Os pedidos novos pelo cardápio digital e pelo PDV ficam pausados até a renovação. Nada é apagado: clientes, pedidos e cardápio continuam guardados.'
  ],
  [
    'O tráfego pago inclui o CRM?',
    'Não. A gestão de tráfego é um serviço da nossa equipe, separado do sistema. Ela traz clientes novos; o plano CRM ou CRM AI ajuda esses clientes a voltarem a pedir.'
  ]
];

export function Plans() {
  const [access, setAccess] = useState<AccessSummary | null>(null);
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState<SubscriptionPlanId | null>(null);
  /** Cobrança automática (Asaas) configurada no servidor. */
  const [automatic, setAutomatic] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState<SoftwarePlanId | null>(null);
  const [taxDocument, setTaxDocument] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [paymentUrl, setPaymentUrl] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  /** Pix dos planos (Mercado Pago do MaisPedidos) ligado no servidor. */
  const [pixOn, setPixOn] = useState(false);
  const [pixPlan, setPixPlan] = useState<SoftwarePlanId | 'meta_pixel' | null>(null);
  /** Cartão de crédito com cobrança mensal (Mercado Pago) ligado no servidor. */
  const [cardOn, setCardOn] = useState(false);
  const [params, setParams] = useSearchParams();
  /** Volta da página do cartão do Mercado Pago. */
  const [cardReturn] = useState(() => params.get('cartao'));
  const [showCardReturn, setShowCardReturn] = useState(Boolean(cardReturn));
  const { user: sessionUser } = useAppSession();

  const loadAccess = () =>
    api
      .access()
      .then(({ access: summary }) => setAccess(summary))
      .catch(() => setNotice('Não foi possível carregar seu plano agora.'));
  useEffect(() => {
    void loadAccess();
    api
      .billingStatus()
      .then(({ automatic: on, pix, card }) => {
        setAutomatic(on);
        setPixOn(Boolean(pix));
        setCardOn(Boolean(card));
      })
      .catch(() => undefined);
  }, []);

  const requestPlan = async (planId: SubscriptionPlanId) => {
    setSending(planId);
    setNotice('');
    try {
      setNotice((await api.requestPlan(planId)).message);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível enviar seu pedido.');
    } finally {
      setSending(null);
    }
  };

  const startCheckout = async () => {
    if (!checkoutPlan) return;
    setSending(checkoutPlan);
    setCheckoutError('');
    try {
      const { invoiceUrl } = await api.startCheckout(checkoutPlan, taxDocument);
      setPaymentUrl(invoiceUrl);
      window.open(invoiceUrl, '_blank', 'noopener');
      void loadAccess();
    } catch (error) {
      setCheckoutError(error instanceof Error ? error.message : 'Não foi possível abrir o pagamento.');
    } finally {
      setSending(null);
    }
  };

  const cancelRenewal = async () => {
    setConfirmCancel(false);
    setNotice('');
    try {
      const { endsAt } = await api.cancelRenewal();
      setNotice(
        endsAt
          ? `Renovação cancelada. O plano continua valendo até ${new Date(endsAt).toLocaleDateString('pt-BR')}.`
          : 'Renovação cancelada.'
      );
      void loadAccess();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível cancelar.');
    }
  };

  const canBuy = access ? access.permissions.includes('team') : false;
  const choose = (planId: SoftwarePlanId) => {
    if (pixOn) setPixPlan(planId);
    else if (automatic) {
      setCheckoutPlan(planId);
      setPaymentUrl('');
      setCheckoutError('');
    } else void requestPlan(planId);
  };
  const situation = access ? describePlan(access) : null;
  const paidPlan = access?.planStatus === 'active' ? access.plan : null;
  const trafficActive = access?.trafficStatus === 'active';
  // O aviso do painel ("Pagar agora") abre direto o Pix do plano.
  const askedToPay = params.get('pagar');
  useEffect(() => {
    if (!askedToPay || !pixOn || !access || !canBuy) return;
    const target = SOFTWARE_PLANS.find((id) => id === askedToPay) ?? paidPlan;
    if (target) setPixPlan(target);
    setParams({}, { replace: true });
  }, [askedToPay, pixOn, access, canBuy, paidPlan, setParams]);

  return (
    <main className="pricing">
      <header className="pricing-top">
        <Logo />
        <Link to="/dashboard">‹ Voltar ao painel</Link>
      </header>

      <section className="pricing-hero">
        <p className="eyebrow">Planos</p>
        <h1>Um plano para cada momento do seu delivery</h1>
        <p>
          Comece pelo essencial e suba quando quiser: cada plano inclui tudo do anterior. Contas novas testam o plano
          CRM por {TRIAL_DAYS} dias.
        </p>
      </section>

      {situation && (
        <div className={`pricing-current is-${situation.tone}`}>
          <div>
            <small>Seu plano</small>
            <strong>{situation.title}</strong>
            <span>{situation.detail}</span>
          </div>
          {pixOn && paidPlan && !access?.planAutomatic && canBuy && (
            <button type="button" className="pricing-pay-now" onClick={() => setPixPlan(paidPlan)}>
              Pagar agora
            </button>
          )}
          {access?.planAutomatic &&
            !access.renewalCancelled &&
            canBuy &&
            (confirmCancel ? (
              <div className="pricing-cancel">
                <span>Cancelar a renovação? O plano vale até o fim do período pago.</span>
                <button type="button" onClick={() => setConfirmCancel(false)}>
                  Não
                </button>
                <button type="button" className="is-danger" onClick={() => void cancelRenewal()}>
                  Cancelar renovação
                </button>
              </div>
            ) : (
              <button type="button" className="pricing-cancel-link" onClick={() => setConfirmCancel(true)}>
                Cancelar renovação
              </button>
            ))}
        </div>
      )}
      {access?.pendingPlan && (
        <p className="pricing-notice">
          Aguardando o pagamento do plano {PLAN_NAMES[access.pendingPlan]}. Assim que for confirmado, o plano é ativado
          sozinho.
        </p>
      )}
      {access && !canBuy && <p className="pricing-notice">Só o dono do estabelecimento contrata ou troca de plano.</p>}
      {notice && (
        <p className="pricing-notice" role="status">
          {notice}
        </p>
      )}

      <div className="pricing-grid">
        {PLAN_CATALOG.map((plan) => {
          const current = paidPlan === plan.id;
          return (
            <TiltCard
              as="article"
              key={plan.id}
              className={`pricing-card${plan.recommended ? ' is-recommended' : ''}${current ? ' is-current' : ''}`}
            >
              {plan.recommended && <em className="pricing-badge">Recomendado</em>}
              <h2>{plan.name}</h2>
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
              <button
                type="button"
                className={plan.recommended ? 'is-primary' : ''}
                disabled={(current && !pixOn) || sending === plan.id || !canBuy}
                onClick={() => choose(plan.id)}
              >
                {current
                  ? pixOn
                    ? 'Pagar mais 1 mês'
                    : 'Seu plano atual'
                  : sending === plan.id
                    ? 'Enviando…'
                    : pixOn
                      ? 'Pagar agora'
                      : 'Quero este plano'}
              </button>
            </TiltCard>
          );
        })}
      </div>

      <section className="pricing-pixel" aria-label={PIXEL_ADDON.name}>
        <div>
          <h3>
            {PIXEL_ADDON.name} · {formatPlanPrice(PIXEL_ADDON.price)}/mês no Essencial
          </h3>
          <p>
            {PIXEL_ADDON.tagline}{' '}
            {paidPlan === 'essential'
              ? access?.pixelAddon?.active && access.pixelAddon.endsAt
                ? `Ativo até ${new Date(access.pixelAddon.endsAt).toLocaleDateString('pt-BR')}. Na renovação do plano, dá para pagar os dois no mesmo Pix.`
                : 'Adicional pago à parte. Também dá para incluir na hora de pagar o plano.'
              : 'Já vem incluído no CRM e no CRM AI.'}
          </p>
        </div>
        {pixOn && canBuy && paidPlan === 'essential' && (
          <button type="button" onClick={() => setPixPlan('meta_pixel')}>
            {access?.pixelAddon?.active ? 'Pagar mais 1 mês do Pixel' : 'Pagar o Pixel'}
          </button>
        )}
      </section>

      <section className="pricing-compare" aria-label="Comparação dos planos">
        <h2>Compare os planos</h2>
        <div className="pricing-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Recurso</th>
                {SOFTWARE_PLANS.map((id) => (
                  <th key={id}>{PLAN_NAMES[id]}</th>
                ))}
              </tr>
            </thead>
            {FEATURE_TABLE.map((group) => (
              <tbody key={group.group}>
                <tr className="pricing-group">
                  <th colSpan={4}>{group.group}</th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.label}>
                    <td>
                      {row.label}
                      {row.soon && <em className="pricing-soon">Em desenvolvimento</em>}
                      {row.paused && <em className="pricing-soon">Em pausa</em>}
                    </td>
                    {SOFTWARE_PLANS.map((id) => (
                      <td key={id} className="pricing-check">
                        {row.limits?.[id] ? (
                          <span className="pricing-limit">{row.limits[id]}</span>
                        ) : planIncludes(id, row.from) ? (
                          <span aria-label="Incluído">✓</span>
                        ) : (
                          <span className="is-off" aria-label="Não incluído">
                            —
                          </span>
                        )}
                      </td>
                    ))}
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
          <button
            type="button"
            className="is-primary"
            disabled={trafficActive || sending === 'traffic_management' || !canBuy}
            onClick={() => void requestPlan('traffic_management')}
          >
            {trafficActive
              ? 'Serviço ativo'
              : sending === 'traffic_management'
                ? 'Enviando…'
                : 'Quero falar com a equipe'}
          </button>
        </aside>
      </section>

      {access && (
        <section className="pricing-agents">
          <h2>Suas IAs</h2>
          <div>
            {access.agents.map((agent) => (
              <article key={agent.id} className={agent.available ? '' : 'is-locked'}>
                <strong>{agent.name}</strong>
                <span>{agent.available ? 'Liberada' : agent.upgradeMessage}</span>
                {agent.limit !== null && (
                  <small>
                    {agent.remaining} de {agent.limit} usos restantes este mês
                  </small>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="pricing-faq">
        <h2>Perguntas frequentes</h2>
        {FAQ.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      {pixPlan && (
        <PagarPlanoPix
          planId={pixPlan}
          renewing={pixPlan === paidPlan || (pixPlan === 'meta_pixel' && Boolean(access?.pixelAddon?.active))}
          pixelDefault={Boolean(access?.pixelAddon)}
          cardOn={cardOn && !access?.planAutomatic}
          payerEmail={sessionUser?.email ?? ''}
          onClose={() => setPixPlan(null)}
          onPaid={() => void loadAccess()}
        />
      )}
      {showCardReturn && cardReturn && (
        <RetornoCartao
          id={cardReturn}
          onClose={() => {
            setShowCardReturn(false);
            setParams({}, { replace: true });
          }}
          onPaid={() => void loadAccess()}
        />
      )}
      {checkoutPlan && (
        <div className="pricing-checkout-backdrop" role="presentation" onMouseDown={() => setCheckoutPlan(null)}>
          <form
            className="pricing-checkout"
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-title"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void startCheckout();
            }}
          >
            <small>Assinatura mensal</small>
            <h2 id="checkout-title">
              Plano {PLAN_NAMES[checkoutPlan]} ·{' '}
              {formatPlanPrice(PLAN_CATALOG.find((plan) => plan.id === checkoutPlan)!.price)}/mês
            </h2>
            {paymentUrl ? (
              <>
                <p>
                  Abrimos a página de pagamento (Pix, boleto ou cartão). Assim que o pagamento for confirmado, o plano é
                  ativado sozinho e renova todo mês.
                </p>
                <a className="pricing-checkout-link" href={paymentUrl} target="_blank" rel="noreferrer">
                  Abrir a página de pagamento de novo
                </a>
                <button type="button" onClick={() => setCheckoutPlan(null)}>
                  Fechar
                </button>
              </>
            ) : (
              <>
                <p>
                  Para emitir a cobrança, informe o CPF ou o CNPJ de quem vai pagar. Você escolhe Pix, boleto ou cartão
                  na página de pagamento.
                </p>
                <label>
                  <span>CPF ou CNPJ</span>
                  <input
                    value={taxDocument}
                    onChange={(event) => {
                      setTaxDocument(event.target.value);
                      setCheckoutError('');
                    }}
                    inputMode="numeric"
                    autoFocus
                    required
                    placeholder="000.000.000-00"
                  />
                </label>
                {checkoutError && (
                  <p className="pricing-checkout-error" role="alert">
                    {checkoutError}
                  </p>
                )}
                <div className="pricing-checkout-actions">
                  <button type="button" onClick={() => setCheckoutPlan(null)}>
                    Voltar
                  </button>
                  <button type="submit" className="is-primary" disabled={sending === checkoutPlan}>
                    {sending === checkoutPlan ? 'Abrindo…' : 'Ir para o pagamento'}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </main>
  );
}
