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
  return {
    uses: used.length,
    customerUses: phone.length >= 10 ? used.filter((order) => digits(order.customerPhone) === phone).length : 0
  };
}
