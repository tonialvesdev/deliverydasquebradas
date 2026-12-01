import type { StorefrontOrder, StorefrontOrderStatus } from '../../src/types';

/**
 * Avisos de "a etapa de um pedido mudou" para integrações (ex.: iFood).
 *
 * As rotas de pedidos só avisam; quem precisa reagir (avisar uma plataforma externa)
 * se inscreve aqui. Assim as rotas não dependem de cada integração, e uma integração
 * fora do ar nunca atrasa nem derruba a mudança de etapa feita no PDV.
 */
export type OrderChange = {
  order: StorefrontOrder;
  previousStatus: StorefrontOrderStatus;
  /** Cancelamento feito pela equipe: motivo escolhido para a plataforma de origem (ex.: código do iFood). */
  cancellationCode?: string;
};

type Listener = (change: OrderChange) => Promise<void> | void;

const listeners = new Set<Listener>();

export function onOrderChange(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Nunca lança nem espera: cada ouvinte roda em segundo plano e cuida das próprias falhas. */
export function notifyOrderChange(change: OrderChange) {
  for (const listener of listeners) {
    try {
      void Promise.resolve(listener(change)).catch((error) =>
        console.warn('[deliverydq] integração de pedidos falhou:', (error as Error)?.message)
      );
    } catch (error) {
      console.warn('[deliverydq] integração de pedidos falhou:', (error as Error)?.message);
    }
  }
}

type PaidListener = (order: StorefrontOrder) => Promise<void> | void;
const paidListeners = new Set<PaidListener>();

/** Quem reage à confirmação de um pagamento online (liberar o pedido, avisar o cliente). */
export function onOrderPaid(listener: PaidListener) {
  paidListeners.add(listener);
  return () => {
    paidListeners.delete(listener);
  };
}

/** Nunca lança nem espera. Se o servidor cair aqui, a verificação de pagamentos libera o pedido depois. */
export function notifyOrderPaid(order: StorefrontOrder) {
  for (const listener of paidListeners)
    void Promise.resolve()
      .then(() => listener(order))
      .catch((error) => console.warn('[deliverydq] pagamento confirmado:', (error as Error)?.message));
}
