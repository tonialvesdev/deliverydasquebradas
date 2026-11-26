import { describe, expect, it } from 'vitest';
import type { StorefrontCustomerAddress, StorefrontOrder } from '../types';
import { customerHistory, repeatOrder, shortAddress, sinceLabel } from './clienteFrequente';

const address = (street: string, number: string, extra: Partial<StorefrontCustomerAddress> = {}) => ({
  cep: '20000-000',
  street,
  number,
  complement: '',
  neighborhood: 'Centro',
  city: 'Rio de Janeiro',
  state: 'RJ',
  ...extra
});

const order = (overrides: Partial<StorefrontOrder>): StorefrontOrder =>
  ({
    id: Math.random().toString(36).slice(2),
    customerName: 'Maria',
    customerPhone: '21999998888',
    items: [],
    total: 0,
    status: 'finished',
    createdAt: '2026-11-01T12:00:00.000Z',
    ...overrides
  }) as StorefrontOrder;

describe('histórico do cliente no PDV', () => {
  it('soma o que o cliente gastou, sem cancelados nem valores a confirmar', () => {
    const history = customerHistory([
      order({ total: 50, createdAt: '2026-11-01T12:00:00.000Z' }),
      order({ total: 70.5, createdAt: '2026-11-10T12:00:00.000Z' }),
      order({ total: 999, status: 'cancelled', createdAt: '2026-11-20T12:00:00.000Z' }),
      order({ total: 30, totalPending: true, createdAt: '2026-11-05T12:00:00.000Z' })
    ]);
    expect(history.orders).toBe(3);
    expect(history.spent).toBe(120.5);
    expect(history.average).toBe(60.25);
    expect(history.lastOrderAt).toBe('2026-11-10T12:00:00.000Z');
  });

  it('lista os endereços diferentes, do mais recente, sem repetir o mesmo escrito de outro jeito', () => {
    const history = customerHistory([
      order({ address: address('Rua das Flores', '120'), createdAt: '2026-11-01T12:00:00.000Z' }),
      order({ address: address('rua das flores ', '120'), createdAt: '2026-11-03T12:00:00.000Z' }),
      order({ address: address('Av. Brasil', '45', { complement: 'Sala 2' }), createdAt: '2026-11-08T12:00:00.000Z' }),
      order({ fulfillment: 'pickup', createdAt: '2026-11-09T12:00:00.000Z' })
    ]);
    expect(history.addresses.map((saved) => saved.street)).toEqual(['Av. Brasil', 'rua das flores ']);
  });

  it('guarda no máximo 4 endereços', () => {
    const orders = Array.from({ length: 6 }, (_, index) =>
      order({ address: address(`Rua ${index}`, '1'), createdAt: `2026-11-0${index + 1}T12:00:00.000Z` })
    );
    expect(customerHistory(orders).addresses).toHaveLength(4);
  });

  it('o último pedido que vale é o que pode ser repetido', () => {
    const history = customerHistory([
      order({
        items: [{ productId: 'p1', name: 'Coca 2L', quantity: 2, unitPrice: 12, total: 24 }],
        createdAt: '2026-11-02T12:00:00.000Z'
      }),
      order({ status: 'cancelled', items: [{ productId: 'p9', name: 'X', quantity: 1, unitPrice: 1, total: 1 }] })
    ]);
    expect(history.lastItems.map((item) => item.name)).toEqual(['Coca 2L']);
  });
});

describe('repetir último pedido', () => {
  it('produto simples volta pelo preço de hoje, com escolhas volta igual e o que saiu do cardápio é avisado', () => {
    const result = repeatOrder(
      [
        { productId: 'coca', name: 'Coca 2L', quantity: 2, unitPrice: 10, total: 20 },
        {
          productId: 'pizza',
          name: 'Pizza Calabresa',
          quantity: 1,
          unitPrice: 55,
          total: 55,
          options: [{ groupId: 'pz-tamanho', group: 'Tamanho', optionId: 'g', name: 'Grande', price: 55 }]
        },
        { productId: 'velho', name: 'Pastel', quantity: 1, unitPrice: 8, total: 8 }
      ],
      [
        { id: 'coca', name: 'Coca 2L', price: 12 },
        { id: 'pizza', name: 'Pizza Calabresa', price: 0 }
      ]
    );
    expect(result.simple).toEqual([{ productId: 'coca', quantity: 2 }]);
    expect(result.withChoices).toHaveLength(1);
    expect(result.withChoices[0]).toMatchObject({ productId: 'pizza', price: 55, quantity: 1 });
    expect(result.missing).toEqual(['Pastel']);
  });
});

describe('textos do cartão', () => {
  it('diz há quanto tempo foi o último pedido', () => {
    const now = new Date('2026-11-26T15:00:00');
    expect(sinceLabel('2026-11-26T10:00:00', now)).toBe('hoje');
    expect(sinceLabel('2026-11-25T10:00:00', now)).toBe('ontem');
    expect(sinceLabel('2026-11-21T10:00:00', now)).toBe('há 5 dias');
    expect(sinceLabel('2026-08-01T10:00:00', now)).toBe('há 3 meses');
  });

  it('mostra o endereço curto', () => {
    expect(shortAddress(address('Rua das Flores', '120', { complement: 'Apto 3' }))).toBe(
      'Rua das Flores, 120 · Apto 3 · Centro'
    );
  });
});
