import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type PlanPixCharge } from '../services/api/client';
import { formatPlanPrice, PLAN_CATALOG, PLAN_NAMES, type SoftwarePlanId } from '../config/planos';

const CHECK_EVERY_MS = 4000;
const hour = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/**
 * "Pagar agora": gera o Pix do plano na conta do MaisPedidos, mostra o QR Code e o copia e cola
 * e espera a confirmação sozinho (pago, o plano vale mais 1 mês).
 */
export function PagarPlanoPix({
  planId,
  renewing,
  onClose,
  onPaid
}: {
  planId: SoftwarePlanId;
  /** Já é o plano atual: o Pix soma mais 1 mês ao período pago. */
  renewing: boolean;
  onClose: () => void;
  onPaid: () => void;
}) {
  const [charge, setCharge] = useState<PlanPixCharge | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const paidNotified = useRef(false);
  const plan = PLAN_CATALOG.find((item) => item.id === planId)!;

  const generate = () => {
    setError('');
    setCharge(null);
    api
      .createPlanPix(planId)
      .then(setCharge)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o Pix agora.')
      );
  };
  useEffect(generate, [planId]);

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
          Plano {PLAN_NAMES[planId]} · {formatPlanPrice(plan.price)}
        </h2>

        {charge?.status === 'paid' ? (
          <>
            <p className="pricing-pix-ok" role="status">
              Pagamento confirmado!{' '}
              {charge.periodEndsAt
                ? `O plano ${PLAN_NAMES[planId]} está liberado até ${day(charge.periodEndsAt)}.`
                : `O plano ${PLAN_NAMES[planId]} está liberado.`}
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
              Abra o app do seu banco, escolha <strong>Pix</strong> e leia o QR Code ou cole o código. O plano é
              liberado aqui sozinho assim que o pagamento cair.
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
