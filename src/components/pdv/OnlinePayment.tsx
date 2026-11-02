import { useEffect, useRef, useState } from 'react';
import { api, type OnlineChargeView } from '../../services/api/client';
import type { OnlinePaymentStatus, OrderOnlinePayment } from '../../types';
import { money } from './orders';
import type { PdvOrder } from './types';

/**
 * Pagamento online no PDV: situação do Pix automático / maquininha no cartão e no detalhe
 * do pedido, cobrança na maquininha (Mercado Pago Point) e estorno de pedido cancelado.
 */

const PROVIDER_LABEL = { mercadopago: 'Mercado Pago', asaas: 'Asaas' } as const;

type Tone = 'pending' | 'paid' | 'expired' | 'refunded' | 'failed';

/** Situação valendo agora: Pix pendente que passou do prazo aparece como expirado. */
function currentStatus(
  payment: Pick<OrderOnlinePayment, 'status' | 'expiresAt'>,
  now = Date.now()
): OnlinePaymentStatus {
  return payment.status === 'pending' && payment.expiresAt && Date.parse(payment.expiresAt) <= now
    ? 'expired'
    : payment.status;
}

export function onlinePaymentText(
  payment: OrderOnlinePayment,
  now = Date.now()
): { short: string; long: string; tone: Tone } {
  const where = payment.kind === 'point' ? 'na maquininha' : `pelo ${PROVIDER_LABEL[payment.provider]}`;
  const name = payment.kind === 'point' ? (payment.method === 'debit_card' ? 'Débito' : 'Crédito') : 'Pix';
  switch (currentStatus(payment, now)) {
    case 'paid':
      return { short: `${name} pago`, long: `${name} pago ${where} e confirmado automaticamente`, tone: 'paid' };
    case 'refunded':
      return { short: 'Estornado', long: `Pagamento estornado ${where}`, tone: 'refunded' };
    case 'refund_pending':
      return { short: 'Estornando', long: 'Estorno pedido ao provedor: aguardando a confirmação', tone: 'refunded' };
    case 'expired':
      return {
        short: payment.kind === 'point' ? 'Cobrança expirada' : 'Pix expirado',
        long:
          payment.kind === 'point'
            ? 'A cobrança na maquininha expirou sem pagamento'
            : 'O Pix expirou sem pagamento: o cliente pode gerar outro no link do pedido',
        tone: 'expired'
      };
    case 'cancelled':
      return { short: 'Cobrança cancelada', long: `Cobrança cancelada ${where}`, tone: 'expired' };
    case 'failed':
      return {
        short: payment.kind === 'point' ? 'Não aprovado' : 'Pix falhou',
        long:
          payment.message ||
          (payment.kind === 'point'
            ? 'O pagamento não foi aprovado na maquininha'
            : 'Não foi possível gerar o Pix automático'),
        tone: 'failed'
      };
    default:
      return {
        short: payment.kind === 'point' ? 'Na maquininha' : 'Aguardando Pix',
        long:
          payment.kind === 'point'
            ? 'Aguardando o pagamento na maquininha'
            : `Aguardando o Pix ${where} (confirma sozinho)`,
        tone: 'pending'
      };
  }
}

/** Selo do cartão do pedido no quadro. */
export function OnlinePaymentBadge({ payment }: { payment: OrderOnlinePayment }) {
  const label = onlinePaymentText(payment);
  return (
    <em className={`pdv-order-online is-${label.tone}`} title={label.long}>
      {label.short}
    </em>
  );
}

/** O PDV só precisa saber se há maquininha (sem credenciais). Falha ou sem permissão: sem maquininha. */
export function usePaymentGatewayStatus() {
  const [status, setStatus] = useState<{ pointReady: boolean; terminalName?: string } | null>(null);
  useEffect(() => {
    let active = true;
    api
      .paymentStatus()
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch(() => {
        if (active) setStatus({ pointReady: false });
      });
    return () => {
      active = false;
    };
  }, []);
  return status;
}

const isCardPayment = (order: PdvOrder) =>
  order.paymentMethod === 'card' || /cart[aã]o|cr[eé]dito|d[eé]bito/i.test(order.payment);

/** Pedido que pode ser cobrado na maquininha agora. */
export const canChargeOnPoint = (order: PdvOrder) =>
  Boolean(
    order.storefrontOrderId &&
      !order.offline &&
      !order.cancelled &&
      !order.paidAt &&
      !order.totalPending &&
      isCardPayment(order)
  );

type Props = { order: PdvOrder; terminalName?: string; onDone: (notice: string) => void };

/**
 * "Cobrar na maquininha": escolhe crédito ou débito, envia o total do pedido (o servidor usa o
 * valor gravado) e acompanha até aprovar, recusar ou ser cancelado.
 */
export function PointChargeButton({ order, terminalName, onDone }: Props) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<'credit_card' | 'debit_card'>(
    /d[eé]bito/i.test(order.payment) ? 'debit_card' : 'credit_card'
  );
  const [charge, setCharge] = useState<OnlineChargeView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const doneRef = useRef(false);

  const waiting = charge?.status === 'pending' || charge?.status === 'creating';

  // Enquanto a maquininha não responde, consulta a cada 2,5 s (o servidor limita a frequência no provedor).
  useEffect(() => {
    if (!open || !waiting || !order.storefrontOrderId) return;
    const timer = window.setInterval(() => {
      void api
        .pointCharge(order.storefrontOrderId!)
        .then(setCharge)
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [open, waiting, order.storefrontOrderId]);

  useEffect(() => {
    if (charge?.status === 'paid' && !doneRef.current) {
      doneRef.current = true;
      onDone(`Pedido #${order.id}: pagamento aprovado na maquininha.`);
    }
  }, [charge?.status, onDone, order.id]);

  // Esc fecha só quando não há cobrança em andamento.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !waiting && !busy) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, waiting, busy]);

  const start = async () => {
    if (!order.storefrontOrderId) return;
    setBusy(true);
    setError('');
    doneRef.current = false;
    try {
      setCharge(await api.startPointCharge(order.storefrontOrderId, method));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar para a maquininha.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!order.storefrontOrderId) return;
    setBusy(true);
    setError('');
    try {
      setCharge(await api.cancelPointCharge(order.storefrontOrderId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível cancelar na maquininha.');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (!waiting && !busy) {
      setOpen(false);
      setCharge(null);
      setError('');
    }
  };
  const status = charge
    ? onlinePaymentText({
        provider: charge.provider,
        kind: 'point',
        status: charge.status,
        amount: charge.amount,
        method: charge.method,
        message: charge.message
      })
    : null;

  return (
    <>
      <button type="button" className="pdv-point-charge" onClick={() => setOpen(true)}>
        Cobrar na maquininha
      </button>
      {open && (
        <div className="pdv-draft-backdrop" role="presentation" onMouseDown={close}>
          <section
            className="pdv-draft-dialog pdv-point-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdv-point-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div>
              <small>
                Pedido #{order.id} · {terminalName || 'Maquininha'}
              </small>
              <h2 id="pdv-point-title">Cobrar na maquininha</h2>
              <p>O valor vai direto para a maquininha: o cliente só escolhe a forma e passa o cartão.</p>
            </div>
            <strong className="pdv-point-amount">{order.total}</strong>
            {!charge || (!waiting && charge.status !== 'paid') ? (
              <>
                <fieldset className="pdv-point-methods">
                  <legend>Forma</legend>
                  {(
                    [
                      ['credit_card', 'Crédito'],
                      ['debit_card', 'Débito']
                    ] as const
                  ).map(([value, label]) => (
                    <label key={value} className={method === value ? 'active' : ''}>
                      <input
                        type="radio"
                        name="point-method"
                        checked={method === value}
                        onChange={() => setMethod(value)}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
                {charge && status && (
                  <p className={`pdv-point-status is-${status.tone}`} role="status">
                    {charge.message && status.tone === 'failed' ? charge.message : status.long}.
                  </p>
                )}
                {error && (
                  <p className="pdv-cancel-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="pdv-cancel-actions">
                  <button type="button" onClick={close} disabled={busy}>
                    Fechar
                  </button>
                  <button type="button" className="primary" onClick={() => void start()} disabled={busy}>
                    {busy ? 'Enviando…' : charge ? 'Enviar de novo' : 'Enviar para a maquininha'}
                  </button>
                </div>
              </>
            ) : charge.status === 'paid' ? (
              <>
                <p className="pdv-point-status is-paid" role="status">
                  <span aria-hidden="true">✓</span> Pagamento aprovado. O pedido já está pago.
                </p>
                <div className="pdv-cancel-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setOpen(false);
                      setCharge(null);
                    }}
                  >
                    Concluir
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="pdv-point-status is-pending" role="status">
                  <i aria-hidden="true" />
                  Aguardando pagamento na maquininha…{charge.message ? ` ${charge.message}` : ''}
                </p>
                {error && (
                  <p className="pdv-cancel-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="pdv-cancel-actions">
                  <button type="button" className="danger" onClick={() => void cancel()} disabled={busy}>
                    {busy ? 'Cancelando…' : 'Cancelar cobrança'}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}

/** Estorno do pagamento online de um pedido cancelado, com confirmação antes. */
export function RefundPaymentButton({ order, onDone }: { order: PdvOrder; onDone: (notice: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const payment = order.onlinePayment;
  if (!payment || !order.storefrontOrderId || !order.cancelled || payment.status !== 'paid') return null;
  const refund = async () => {
    setBusy(true);
    setError('');
    try {
      const charge = await api.refundOrderPayment(order.storefrontOrderId!);
      onDone(
        charge.status === 'refunded'
          ? `Pedido #${order.id}: pagamento estornado para o cliente.`
          : `Pedido #${order.id}: estorno pedido ao provedor; a confirmação chega em instantes.`
      );
      setConfirming(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível estornar.');
    } finally {
      setBusy(false);
    }
  };
  if (!confirming)
    return (
      <button type="button" className="pdv-refund" onClick={() => setConfirming(true)}>
        Estornar pagamento
      </button>
    );
  return (
    <div className="pdv-refund-confirm" role="group" aria-label="Confirmar estorno">
      <span>
        Devolver {money(payment.amount)} ao cliente {payment.kind === 'point' ? 'no cartão' : 'pelo Pix'}? Não dá para
        desfazer.
      </span>
      <div>
        <button type="button" onClick={() => setConfirming(false)} disabled={busy}>
          Voltar
        </button>
        <button type="button" className="danger" onClick={() => void refund()} disabled={busy}>
          {busy ? 'Estornando…' : 'Estornar'}
        </button>
      </div>
      {error && (
        <p className="pdv-cancel-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
