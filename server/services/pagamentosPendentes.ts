import type { Business, StorefrontOrder } from '../../src/types';
import { cancelMessage } from '../../src/utils/cancelamento';
import { readCollection } from '../database/repository';
import { changeOrderStatus, releasePaidOrder } from '../routes/storefront';
import { sendBotText } from './atendenteEnvio';
import { reportServerError } from './errorReports';
import { noticeSettingsFor } from './orderNotices';
import {
  chargesForOrder,
  effectiveStatus,
  expireOverduePix,
  PIX_TTL_MS,
  retryCancelledPixRefunds
} from './payments/charges';
import { offerNewPix, purgeOldDrafts } from './pedidoWhatsapp';

/**
 * O que acontece com um Pix automático sem pagamento: passou do prazo, a cobrança é cancelada no provedor e o cliente
 * pode gerar outra; sem resposta por mais um tempo, o pedido é cancelado. Pedido nunca entrou em preparo, então não há
 * estoque a devolver. Também libera pedido pago cujo aviso se perdeu numa queda do servidor.
 */

/** Tempo depois do último Pix vencido até cancelar o pedido. */
export const UNPAID_CANCEL_MS = 30 * 60_000;
const SWEEP_INTERVAL_MS = 30_000;

export async function cancelUnpaid(business: Business, order: StorefrontOrder) {
  const message = cancelMessage('payment_not_confirmed', {
    customer: order.customerName,
    orderNumber: order.orderNumber,
    store: business.name
  });
  const cancelled = await changeOrderStatus(business, order.id, 'cancelled', (current) =>
    // Conferido na transação: pode ter sido pago ou aceito pela equipe neste instante.
    current.status !== 'waiting' || current.paidAt || !current.awaitingPayment
      ? null
      : {
          cancelReason: 'payment_not_confirmed',
          cancelMessage: message,
          cancelledAt: new Date().toISOString()
        }
  );
  if (!cancelled || cancelled.source !== 'whatsapp') return;
  // Com o aviso de cancelamento ligado, o cliente já recebe a mensagem configurada pela loja.
  const notices = await noticeSettingsFor(business.id);
  if (!notices.steps.cancelled?.enabled) await sendBotText(business, cancelled.customerPhone, message);
}

/** Uma volta da verificação. O prazo é contado a partir do último Pix (gerar outro dá mais tempo ao cliente). */
export async function runPaymentSweep(now = Date.now()) {
  const businesses = await readCollection<Business>('businesses');
  const businessOf = (id: string) => businesses.find((item) => item.id === id);

  for (const charge of await expireOverduePix(now)) {
    const business = businessOf(charge.businessId);
    if (business) await offerNewPix(business, charge).catch((error) => reportServerError(error, 'oferta de novo Pix'));
  }

  const waiting = (await readCollection<StorefrontOrder>('storefront-orders')).filter((order) => order.awaitingPayment);
  for (const order of waiting) {
    try {
      if (order.paidAt) {
        await releasePaidOrder(order.id);
        continue;
      }
      const business = businessOf(order.businessId);
      if (!business || order.status !== 'waiting') continue;
      const latest = (await chargesForOrder(order.businessId, order.id, 'pix')).at(-1);
      // Pago a menos do que o total fica para a equipe conferir, e Pix ainda válido continua esperando.
      if (latest?.status === 'paid' || (latest && effectiveStatus(latest, now) === 'pending')) continue;
      const lastExpiry = Date.parse(latest?.expiresAt ?? '') || Date.parse(order.createdAt) + PIX_TTL_MS;
      if (now >= lastExpiry + UNPAID_CANCEL_MS) await cancelUnpaid(business, order);
    } catch (error) {
      await reportServerError(error, `pagamento do pedido ${order.orderNumber}`);
    }
  }
  // Pix de pedido cancelado que não voltou na hora: nova tentativa de estorno (até 24 h depois do cancelamento).
  await retryCancelledPixRefunds(now).catch((error) => reportServerError(error, 'estorno automático do Pix'));
  await purgeOldDrafts(now);
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

export function startPaymentWorker() {
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runPaymentSweep()
      .catch((error) => void reportServerError(error, 'verificação de pagamentos'))
      .finally(() => {
        running = false;
      });
  }, SWEEP_INTERVAL_MS);
  timer.unref();
}
