import type { Business, StorefrontOrder, StorefrontOrderStatus } from '../../src/types';
import { reportServerError } from './errorReports';
import { notifyOrderStatus } from './orderNotices';
import { sendOrderPush } from './pushPedido';
import { enqueueOrderPrint } from './printQueue';
import { syncOrderStock } from './stock';

/**
 * O que acontece depois que um pedido nasce, muda de etapa ou é editado, além de gravar o pedido:
 * baixa (ou devolução) de estoque e aviso de status no WhatsApp. Um ponto só, chamado pelas rotas de pedido.
 * Nada daqui pode atrapalhar a mudança de status: erros são registrados e a resposta segue.
 */

const pending = new Set<Promise<unknown>>();

/** Espera os avisos em andamento terminarem (testes e encerramento do servidor). */
export const settleOrderEffects = () => Promise.allSettled([...pending]);

type Options = {
  /** Etapa anterior; sem ela (pedido novo) a etapa atual conta como mudança. */
  previousStatus?: StorefrontOrderStatus;
  /** false quando o aviso ao cliente já é tratado em outro lugar (cancelamento com mensagem do motivo) ou não se aplica (edição). */
  notify?: boolean;
};

export async function applyOrderEffects(business: Business, order: StorefrontOrder, options: Options = {}) {
  try {
    await syncOrderStock(order);
  } catch (error) {
    void reportServerError(error, `estoque do pedido ${order.orderNumber}`);
  }
  // Comanda automática: entra na fila quando o pedido entra em preparo. Edição (mesma etapa) não imprime de novo.
  if (options.previousStatus !== order.status)
    await enqueueOrderPrint(order).catch((error) => {
      void reportServerError(error, `comanda do pedido ${order.orderNumber}`);
    });
  // Aviso no celular (página de acompanhamento): vai em toda mudança de etapa, inclusive no cancelamento.
  if (options.previousStatus && options.previousStatus !== order.status) {
    const push: Promise<void> = sendOrderPush(order, options.previousStatus, business.name)
      .then(
        () => undefined,
        (error) => {
          void reportServerError(error, `aviso no celular do pedido ${order.orderNumber}`);
        }
      )
      .finally(() => pending.delete(push));
    pending.add(push);
  }
  if (options.notify === false) return;
  // Assíncrono e sem esperar: o WhatsApp pode demorar ou falhar sem atrasar o painel.
  const task: Promise<void> = notifyOrderStatus(business, order, options.previousStatus)
    .then(
      () => undefined,
      (error) => {
        void reportServerError(error, `aviso do pedido ${order.orderNumber}`);
      }
    )
    .finally(() => pending.delete(task));
  pending.add(task);
}
