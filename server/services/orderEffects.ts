import type { Business, StorefrontOrder, StorefrontOrderStatus } from '../../src/types';
import { reportServerError } from './errorReports';
import { sendOrderPush } from './pushPedido';
import { enqueueOrderPrint } from './printQueue';

/**
 * O que acontece depois que um pedido nasce, muda de etapa ou é editado, além de gravar o pedido: a comanda
 * automática e o aviso no celular do cliente (página de acompanhamento). Um ponto só, chamado pelas rotas de pedido.
 * Nada daqui pode atrapalhar a mudança de status: erros são registrados e a resposta segue.
 */

const pending = new Set<Promise<unknown>>();

/** Espera os avisos em andamento terminarem (testes e encerramento do servidor). */
export const settleOrderEffects = () => Promise.allSettled([...pending]);

type Options = {
  /** Etapa anterior; sem ela (pedido novo) a etapa atual conta como mudança. */
  previousStatus?: StorefrontOrderStatus;
  /** Mantido por compatibilidade com quem chama: o aviso ao cliente é só o do celular. */
  notify?: boolean;
};

export async function applyOrderEffects(business: Business, order: StorefrontOrder, options: Options = {}) {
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
}
