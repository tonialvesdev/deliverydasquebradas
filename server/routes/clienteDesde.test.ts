import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../src/types';
import { customerSinceFor, withCustomerSince } from './storefront';

const pedido = (id: string, createdAt: string, extra: Partial<StorefrontOrder> = {}) =>
  ({
    id,
    businessId: 'loja',
    customerPhone: '(21) 99999-0000',
    status: 'finished',
    createdAt,
    ...extra
  }) as StorefrontOrder;

describe('cliente desde', () => {
  const historico = [
    pedido('a', '2026-03-10T12:00:00Z'),
    pedido('b', '2026-01-05T12:00:00Z', { status: 'cancelled' }),
    pedido('c', '2026-05-01T12:00:00Z'),
    pedido('d', '2026-02-01T12:00:00Z', { businessId: 'outra' }),
    pedido('e', '2026-01-01T12:00:00Z', { customerPhone: '(21) 98888-0000' })
  ];

  it('acha o pedido mais antigo do mesmo telefone na loja, sem cancelados', () => {
    expect(customerSinceFor(historico, 'loja', '21999990000')).toBe('2026-03-10T12:00:00Z');
  });

  it('sem telefone que identifique alguém, não marca nada', () => {
    expect(customerSinceFor(historico, 'loja', '1234')).toBeUndefined();
  });

  it('completa os pedidos antigos do quadro só quando há um pedido anterior', () => {
    const [primeiro, depois] = withCustomerSince([historico[0]!, historico[2]!], historico);
    expect(primeiro!.customerSince).toBeUndefined();
    expect(depois!.customerSince).toBe('2026-03-10T12:00:00Z');
  });
});
