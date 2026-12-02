import type { OnlinePaymentStatus, OrderOnlinePayment } from '../../types';

/**
 * Pagamento online no PDV: situação do Pix automático / maquininha no cartão e no detalhe
 * do pedido, cobrança na maquininha (Mercado Pago Point) e estorno de pedido cancelado.
 */

const PROVIDER_LABEL = { mercadopago: 'Mercado Pago' } as const;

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
