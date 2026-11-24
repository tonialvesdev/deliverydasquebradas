import type { StorefrontOrder } from '../../src/types';
import { phoneKey } from '../../src/utils/crm';

/** Com ou sem o 55 do Brasil, é o mesmo telefone. */
const digits = phoneKey;

/**
 * Quantas vezes o cupom já foi usado na loja e por este telefone. Conta direto dos
 * pedidos (cancelados não contam), então não há contador para ficar fora de sincronia.
 */
export function couponUsage(orders: StorefrontOrder[], businessId: string, code: string, customerPhone = '') {
  const phone = digits(customerPhone);
  const used = orders.filter(
    (order) => order.businessId === businessId && order.couponCode === code && order.status !== 'cancelled'
  );
  const known = phone.length >= 10;
  return {
    uses: used.length,
    customerUses: known ? used.filter((order) => digits(order.customerPhone) === phone).length : 0,
    // Cupom de primeira compra: conta qualquer pedido deste telefone (sem o telefone, fica para o fechamento).
    customerOrders: known
      ? orders.filter(
          (order) =>
            order.businessId === businessId && order.status !== 'cancelled' && digits(order.customerPhone) === phone
        ).length
      : 0
  };
}
