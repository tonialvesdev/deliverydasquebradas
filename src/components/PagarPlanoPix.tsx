import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type PlanPixCharge } from '../services/api/client';
import { formatPlanPrice, PIXEL_ADDON, PLAN_CATALOG, PLAN_NAMES, type SoftwarePlanId } from '../config/planos';

const CHECK_EVERY_MS = 4000;
const hour = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/**
 * "Pagar agora": gera o Pix do plano na conta do MaisPedidos, mostra o QR Code e o copia e cola
 * e espera a confirmação sozinho (pago, o plano vale mais 1 mês). No Essencial, antes do Pix, uma
 * caixa pergunta se o Pixel da Meta (adicional) vai junto. 'meta_pixel' paga só o Pixel.
 */
export function PagarPlanoPix({
  planId,
  renewing,
  pixelDefault = false,
  onClose,
  onPaid
}: {
  planId: SoftwarePlanId | 'meta_pixel';
  /** Já é o plano atual: o Pix soma mais 1 mês ao período pago. */
  renewing: boolean;
  /** A caixa do Pixel já vem marcada (a loja já tem ou já teve o Pixel). */
  pixelDefault?: boolean;
  onClose: () => void;
  onPaid: () => void;
}) {
  const asksPixel = planId === 'essential';
  const [choosing, setChoosing] = useState(asksPixel);
  const [withPixel, setWithPixel] = useState(asksPixel && pixelDefault);
  const [charge, setCharge] = useState<PlanPixCharge | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const paidNotified = useRef(false);
  const basePrice =
    planId === 'meta_pixel' ? PIXEL_ADDON.price : PLAN_CATALOG.find((item) => item.id === planId)!.price;
  const pixelIncluded = asksPixel && withPixel;
  const total = basePrice + (pixelIncluded ? PIXEL_ADDON.price : 0);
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
      .createPlanPix(planId, pixelIncluded)
      .then(setCharge)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o Pix agora.')
      );
  };
  // Sem pergunta (CRM, CRM AI ou só o Pixel), o Pix sai na hora.
  useEffect(() => {
    if (!asksPixel) generate();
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
        <small>{renewing ? 'Renovar por mais 1 mês' : 'Pagamento do plano'}</small>
        <h2 id="pix-title">
          {name}
          {pixelIncluded ? ' + Pixel' : ''} · {formatPlanPrice(total)}
        </h2>

        {choosing ? (
          <>
            <label className="pricing-pix-addon">
              <input type="checkbox" checked={withPixel} onChange={(event) => setWithPixel(event.target.checked)} />
              <span>
                <strong>
                  {pixelDefault ? 'Renovar' : 'Incluir'} o Pixel da Meta (+{formatPlanPrice(PIXEL_ADDON.price)}/mês)
                </strong>
                <small>{PIXEL_ADDON.tagline} Vence no mesmo dia que o plano.</small>
              </span>
            </label>
            <p className="pricing-pix-total">
              Total do Pix: <strong>{formatPlanPrice(total)}</strong>
            </p>
            <div className="pricing-checkout-actions">
              <button type="button" onClick={onClose}>
                Fechar
              </button>
              <button type="button" className="is-primary" onClick={generate}>
                Gerar o Pix
              </button>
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
