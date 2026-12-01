import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type PlanPixCharge } from '../services/api/client';
import { formatPlanPrice, PIXEL_ADDON, PLAN_CATALOG, PLAN_NAMES, type SoftwarePlanId } from '../config/planos';

const CHECK_EVERY_MS = 4000;
const hour = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/**
 * "Pagar agora": gera o Pix do plano na conta do Delivery das Quebradas, mostra o QR Code e o copia e cola
 * e espera a confirmação sozinho (pago, o plano vale mais 1 mês). No Essencial, antes do Pix, uma
 * caixa pergunta se o Pixel da Meta (adicional) vai junto. 'meta_pixel' paga só o Pixel.
 * Com o cartão ligado, a pessoa escolhe entre Pix (1 mês) e cartão de crédito (cobrança todo mês até
 * cancelar): o cartão é digitado na página do Mercado Pago, que volta para /planos?cartao=<id>.
 */
export function PagarPlanoPix({
  planId,
  renewing,
  pixelDefault = false,
  cardOn = false,
  payerEmail = '',
  onClose,
  onPaid
}: {
  planId: SoftwarePlanId | 'meta_pixel';
  /** Já é o plano atual: o Pix soma mais 1 mês ao período pago. */
  renewing: boolean;
  /** A caixa do Pixel já vem marcada (a loja já tem ou já teve o Pixel). */
  pixelDefault?: boolean;
  /** Oferece o cartão de crédito com cobrança mensal automática. */
  cardOn?: boolean;
  /** E-mail sugerido para a conta do Mercado Pago (o do login). */
  payerEmail?: string;
  onClose: () => void;
  onPaid: () => void;
}) {
  const asksPixel = planId === 'essential';
  const offersCard = cardOn && planId !== 'meta_pixel';
  // Plano do sistema sempre passa pela escolha: é onde fica o campo do cupom de desconto. Só o Pixel avulso vai direto.
  const hasChoice = planId !== 'meta_pixel';
  const [choosing, setChoosing] = useState(hasChoice);
  const [couponText, setCouponText] = useState('');
  const [coupon, setCoupon] = useState<{ code: string; percentOff: number } | null>(null);
  const [couponMessage, setCouponMessage] = useState('');
  const [method, setMethod] = useState<'pix' | 'card'>('pix');
  const [email, setEmail] = useState(payerEmail);
  const [redirecting, setRedirecting] = useState(false);
  const [withPixel, setWithPixel] = useState(asksPixel && pixelDefault);
  const [charge, setCharge] = useState<PlanPixCharge | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const paidNotified = useRef(false);
  const basePrice =
    planId === 'meta_pixel' ? PIXEL_ADDON.price : PLAN_CATALOG.find((item) => item.id === planId)!.price;
  const pixelIncluded = asksPixel && withPixel;
  const fullTotal = basePrice + (pixelIncluded ? PIXEL_ADDON.price : 0);
  // Com o cupom, o Pix sai com desconto (o cartão continua com o valor cheio). Mesma conta do servidor, em centavos:
  // o valor mostrado antes de gerar é o mesmo do Pix.
  const pixTotal = coupon
    ? Math.max(100, Math.round(Math.round(fullTotal * 100) * (1 - coupon.percentOff / 100))) / 100
    : fullTotal;
  const total = charge ? charge.amountCents / 100 : method === 'card' ? fullTotal : pixTotal;
  const name = planId === 'meta_pixel' ? PIXEL_ADDON.name : `Plano ${PLAN_NAMES[planId]}`;
  const paidName =
    planId === 'meta_pixel'
      ? 'O Pixel da Meta está'
      : charge?.withPixel
        ? `O plano ${PLAN_NAMES[planId]} e o Pixel da Meta estão`
        : `O plano ${PLAN_NAMES[planId]} está`;

  const generate = () => {
    setError('');
    setCharge(null);
    setChoosing(false);
    api
      .createPlanPix(planId, pixelIncluded, coupon?.code ?? '')
      .then(setCharge)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o Pix agora.');
        // Volta à escolha (ex.: o cupom esgotou): dá para tirar o cupom e gerar de novo.
        if (hasChoice) setChoosing(true);
      });
  };
  const applyCoupon = () => {
    const code = couponText.trim();
    if (!code) return;
    setCouponMessage('');
    api
      .checkPlanCoupon(planId, code)
      .then((found) => {
        setCoupon(found);
        setCouponMessage(`Cupom ${found.code}: ${found.percentOff}% de desconto no Pix.`);
      })
      .catch((reason: unknown) => {
        setCoupon(null);
        setCouponMessage(reason instanceof Error ? reason.message : 'Cupom não encontrado.');
      });
  };
  /** Cartão: cria a assinatura e leva para a página do Mercado Pago. */
  const goToCard = () => {
    if (planId === 'meta_pixel') return;
    setError('');
    setRedirecting(true);
    api
      .createPlanCard(planId, pixelIncluded, email.trim())
      .then(({ initPoint }) => window.location.assign(initPoint))
      .catch((reason: unknown) => {
        setRedirecting(false);
        setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o pagamento no cartão.');
      });
  };
  const card = method === 'card';

  // Sem escolha (só o Pixel da Meta), o Pix sai na hora.
  useEffect(() => {
    if (!hasChoice) generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planId]);

  // Confere o pagamento enquanto o Pix está valendo.
  const waiting = charge?.status === 'pending';
  const chargeId = charge?.id;
  useEffect(() => {
    if (!waiting || !chargeId) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      api
        .planPix(chargeId)
        .then((fresh) => setCharge(fresh))
        .catch(() => undefined);
    }, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [waiting, chargeId]);

  useEffect(() => {
    if (charge?.status === 'paid' && !paidNotified.current) {
      paidNotified.current = true;
      onPaid();
    }
  }, [charge?.status, onPaid]);

  const expired = charge && (charge.status === 'expired' || (waiting && Date.parse(charge.expiresAt) < now));
  const copy = async () => {
    if (!charge) return;
    try {
      await navigator.clipboard.writeText(charge.qrCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Não deu para copiar. Selecione o código e copie com o dedo ou o mouse.');
    }
  };

  // Direto no <body>: a página de planos entra com animação (transform), que prenderia a janela
  // ao tamanho da página inteira em vez da tela.
  return createPortal(
    <div className="pricing-checkout-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="pricing-checkout pricing-pix"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pix-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <small>
          {choosing && card
            ? 'Assinatura mensal no cartão'
            : renewing
              ? 'Renovar por mais 1 mês'
              : 'Pagamento do plano'}
        </small>
        <h2 id="pix-title">
          {name}
          {pixelIncluded ? ' + Pixel' : ''} · {formatPlanPrice(total)}
        </h2>

        {choosing ? (
          <>
            {offersCard && (
              <fieldset className="pricing-pay-method">
                <legend>Como pagar</legend>
                <label>
                  <input type="radio" name="metodo" checked={!card} onChange={() => setMethod('pix')} />
                  <span>
                    <strong>Pix</strong>
                    <small>Paga 1 mês agora. Perto de vencer, o painel avisa para pagar de novo.</small>
                  </span>
                </label>
                <label>
                  <input type="radio" name="metodo" checked={card} onChange={() => setMethod('card')} />
                  <span>
                    <strong>Cartão de crédito</strong>
                    <small>Cobrado sozinho todo mês, até você cancelar aqui na tela de planos.</small>
                  </span>
                </label>
              </fieldset>
            )}
            {asksPixel && (
              <label className="pricing-pix-addon">
                <input type="checkbox" checked={withPixel} onChange={(event) => setWithPixel(event.target.checked)} />
                <span>
                  <strong>
                    {pixelDefault ? 'Renovar' : 'Incluir'} o Pixel da Meta (+{formatPlanPrice(PIXEL_ADDON.price)}/mês)
                  </strong>
                  <small>{PIXEL_ADDON.tagline} Vence no mesmo dia que o plano.</small>
                </span>
              </label>
            )}
            {card && (
              <label className="pricing-card-email">
                <span>E-mail da sua conta do Mercado Pago</span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <small>Use o mesmo e-mail com que você entra no Mercado Pago, senão ele recusa o cartão.</small>
              </label>
            )}
            {!card && planId !== 'meta_pixel' && (
              <div className="pricing-coupon">
                <label>
                  <span>Cupom de desconto</span>
                  <input
                    value={couponText}
                    onChange={(event) => {
                      setCouponText(event.target.value.toUpperCase());
                      setCoupon(null);
                      setCouponMessage('');
                    }}
                    placeholder="Opcional"
                    autoComplete="off"
                    maxLength={24}
                  />
                </label>
                <button type="button" onClick={applyCoupon} disabled={!couponText.trim()}>
                  Aplicar
                </button>
                {couponMessage && (
                  <small role="status" className={coupon ? 'is-ok' : 'is-erro'}>
                    {couponMessage}
                  </small>
                )}
              </div>
            )}
            <p className="pricing-pix-total">
              {card ? 'Cobrança por mês' : 'Total do Pix'}: <strong>{formatPlanPrice(total)}</strong>
              {!card && coupon && <small> (de {formatPlanPrice(fullTotal)})</small>}
            </p>
            {error && (
              <p className="pricing-checkout-error" role="alert">
                {error}
              </p>
            )}
            <div className="pricing-checkout-actions">
              <button type="button" onClick={onClose}>
                Fechar
              </button>
              {card ? (
                <button type="button" className="is-primary" disabled={redirecting} onClick={goToCard}>
                  {redirecting ? 'Abrindo o Mercado Pago…' : 'Pôr o cartão no Mercado Pago'}
                </button>
              ) : (
                <button type="button" className="is-primary" onClick={generate}>
                  Gerar o Pix
                </button>
              )}
            </div>
          </>
        ) : charge?.status === 'paid' ? (
          <>
            <p className="pricing-pix-ok" role="status">
              Pagamento confirmado!{' '}
              {charge.periodEndsAt
                ? `${paidName} liberado${charge.withPixel ? 's' : ''} até ${day(charge.periodEndsAt)}.`
                : `${paidName} liberado${charge.withPixel ? 's' : ''}.`}
            </p>
            <div className="pricing-checkout-actions">
              <button type="button" className="is-primary" onClick={onClose}>
                Pronto
              </button>
            </div>
          </>
        ) : error ? (
          <>
            <p className="pricing-checkout-error" role="alert">
              {error}
            </p>
            <div className="pricing-checkout-actions">
              <button type="button" onClick={onClose}>
                Fechar
              </button>
              {!charge && (
                <button type="button" className="is-primary" onClick={generate}>
                  Tentar de novo
                </button>
              )}
            </div>
          </>
        ) : !charge ? (
          <p role="status">Gerando o Pix…</p>
        ) : expired || charge.status === 'failed' ? (
          <>
            <p>Este Pix venceu sem pagamento. Gere outro para pagar agora.</p>
            <div className="pricing-checkout-actions">
              <button type="button" onClick={onClose}>
                Fechar
              </button>
              <button type="button" className="is-primary" onClick={generate}>
                Gerar outro Pix
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Abra o app do seu banco, escolha <strong>Pix</strong> e leia o QR Code ou cole o código. A liberação
              acontece aqui sozinha assim que o pagamento cair.
            </p>
            {charge.qrCodeBase64 && (
              <img
                className="pricing-pix-qr"
                src={`data:image/png;base64,${charge.qrCodeBase64}`}
                alt="QR Code do Pix"
                width={220}
                height={220}
              />
            )}
            <label>
              <span>Pix copia e cola</span>
              <textarea readOnly rows={3} value={charge.qrCode} onFocus={(event) => event.currentTarget.select()} />
            </label>
            <div className="pricing-checkout-actions">
              <button type="button" onClick={onClose}>
                Fechar
              </button>
              <button type="button" className="is-primary" onClick={() => void copy()}>
                {copied ? 'Código copiado' : 'Copiar código'}
              </button>
            </div>
            <p className="pricing-pix-wait" role="status">
              <span className="pricing-pix-dot" aria-hidden="true" />
              Aguardando o pagamento · vale até {hour(charge.expiresAt)}
            </p>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
