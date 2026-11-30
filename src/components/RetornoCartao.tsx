import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type PlanCardSubscription } from '../services/api/client';
import { PLAN_NAMES } from '../config/planos';

const CHECK_EVERY_MS = 4000;
/** Depois disso, para de perguntar: o Mercado Pago avisa sozinho e o plano libera do mesmo jeito. */
const GIVE_UP_MS = 3 * 60_000;
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/**
 * Volta da página do cartão do Mercado Pago (/planos?cartao=<id>): confere se o cartão foi aceito e a
 * primeira cobrança caiu, e mostra até quando o plano está pago.
 */
export function RetornoCartao({ id, onClose, onPaid }: { id: string; onClose: () => void; onPaid: () => void }) {
  const [card, setCard] = useState<PlanCardSubscription | null>(null);
  const [error, setError] = useState('');
  const [gaveUp, setGaveUp] = useState(false);
  const notified = useRef(false);
  const paid = card?.status === 'authorized' && Boolean(card.periodEndsAt);
  const closed = card?.status === 'cancelled' && !card.periodEndsAt;
  /** Cancelada depois de cobrar (no Mercado Pago ou aqui): o mês pago continua valendo, sem renovar. */
  const endedPaid = card?.status === 'cancelled' && Boolean(card.periodEndsAt);

  useEffect(() => {
    const started = Date.now();
    let timer = 0;
    let live = true;
    const check = () =>
      api
        .planCard(id)
        .then((fresh) => {
          if (!live) return;
          setCard(fresh);
          const done = (fresh.status === 'authorized' && fresh.periodEndsAt) || fresh.status === 'cancelled';
          if (done) return;
          if (Date.now() - started > GIVE_UP_MS) setGaveUp(true);
          else timer = window.setTimeout(check, CHECK_EVERY_MS);
        })
        .catch((reason: unknown) => {
          if (live) setError(reason instanceof Error ? reason.message : 'Não foi possível conferir o cartão.');
        });
    void check();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [id]);

  useEffect(() => {
    if (paid && !notified.current) {
      notified.current = true;
      onPaid();
    }
  }, [paid, onPaid]);

  const plan = card ? `plano ${PLAN_NAMES[card.planId]}${card.withPixel ? ' com o Pixel da Meta' : ''}` : 'plano';

  return createPortal(
    <div className="pricing-checkout-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="pricing-checkout pricing-pix"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cartao-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <small>Assinatura mensal no cartão</small>
        <h2 id="cartao-title">Pagamento no cartão de crédito</h2>
        {error ? (
          <p className="pricing-checkout-error" role="alert">
            {error}
          </p>
        ) : paid ? (
          <p className="pricing-pix-ok" role="status">
            Cartão aprovado! O {plan} está liberado até {day(card!.periodEndsAt!)} e renova sozinho todo mês. Para
            parar, use &quot;Cancelar renovação&quot; aqui na tela de planos.
          </p>
        ) : endedPaid ? (
          <p role="status">
            A assinatura no cartão foi cancelada e não renova mais. O {plan} continua liberado até{' '}
            {day(card!.periodEndsAt!)}.
          </p>
        ) : closed ? (
          <p className="pricing-checkout-error" role="alert">
            O Mercado Pago não aprovou o cartão. Tente de novo com outro cartão ou pague por Pix.
          </p>
        ) : gaveUp ? (
          <p role="status">
            O Mercado Pago ainda está processando o cartão. Pode fechar esta janela: quando a cobrança cair, o {plan} é
            liberado sozinho.
          </p>
        ) : (
          <p className="pricing-pix-wait" role="status">
            <span className="pricing-pix-dot" aria-hidden="true" />
            Conferindo o cartão no Mercado Pago…
          </p>
        )}
        <div className="pricing-checkout-actions">
          <button type="button" className={paid ? 'is-primary' : undefined} onClick={onClose}>
            {paid ? 'Pronto' : 'Fechar'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
