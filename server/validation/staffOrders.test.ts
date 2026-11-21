import { describe, expect, it } from 'vitest';
import type { MenuProduct, StorefrontOrder } from '../../src/types';
import { nextOrderNumber } from '../routes/storefront';
import { parseStaffOrder, paymentKind } from './staffOrders';

const catalog = [
  {
    id: 'calabresa',
    businessId: 'b1',
    name: 'Pizza Calabresa',
    description: '',
    category: 'Pizzas',
    price: 49.9,
    available: true
  }
] as MenuProduct[];
const address = {
  cep: '22780-580',
  street: 'Rua São Jorge',
  number: '400',
  complement: '',
  neighborhood: 'Centro',
  city: 'Rio de Janeiro',
  state: 'rj'
};

describe('pedidos da equipe', () => {
  it('recalcula subtotal e total no servidor', () => {
    const parsed = parseStaffOrder(
      {
        customerName: ' Maria ',
        customerPhone: '(21) 99999-0000',
        fulfillment: 'delivery',
        address,
        deliveryFee: 8,
        items: [
          { productId: 'calabresa', name: 'Pizza Calabresa', quantity: 2, unitPrice: 49.9 },
          { name: 'Borda extra', quantity: 1, unitPrice: 5 }
        ],
        paymentLabel: 'Cartão na entrega',
        subtotal: 1,
        total: 1
      },
      catalog
    );
    expect(parsed).toMatchObject({
      value: {
        customerName: 'Maria',
        subtotal: 104.8,
        deliveryFee: 8,
        total: 112.8,
        payment: 'card',
        paymentLabel: 'Cartão na entrega'
      }
    });
    if ('value' in parsed) {
      expect(parsed.value.address).toMatchObject({ cep: '22780580', state: 'RJ' });
      expect(parsed.value.items[1].productId).toBe('');
    }
  });

  it('não cobra taxa de entrega em retirada ou mesa', () => {
    const parsed = parseStaffOrder(
      {
        customerName: 'Ana',
        fulfillment: 'table',
        tableNumber: 4,
        deliveryFee: 10,
        items: [{ name: 'Suco', quantity: 1, unitPrice: 9 }],
        paymentLabel: 'Pix'
      },
      catalog
    );
    expect(parsed).toMatchObject({ value: { fulfillment: 'table', tableNumber: 4, deliveryFee: 0, total: 9 } });
  });

  it('recusa dados incompletos ou fora do limite', () => {
    const item = { name: 'Pizza', quantity: 1, unitPrice: 40 };
    expect(parseStaffOrder({ customerName: '', fulfillment: 'pickup', items: [item] }, catalog)).toHaveProperty(
      'error'
    );
    expect(parseStaffOrder({ customerName: 'Ana', fulfillment: 'delivery', items: [item] }, catalog)).toHaveProperty(
      'error'
    );
    expect(parseStaffOrder({ customerName: 'Ana', fulfillment: 'table', items: [item] }, catalog)).toHaveProperty(
      'error'
    );
    expect(parseStaffOrder({ customerName: 'Ana', fulfillment: 'pickup', items: [] }, catalog)).toHaveProperty('error');
    expect(
      parseStaffOrder({ customerName: 'Ana', fulfillment: 'pickup', items: [{ ...item, quantity: 0 }] }, catalog)
    ).toHaveProperty('error');
    expect(
      parseStaffOrder({ customerName: 'Ana', fulfillment: 'pickup', items: [{ ...item, unitPrice: -1 }] }, catalog)
    ).toHaveProperty('error');
  });

  it('só aceita total a confirmar quando a origem permite (WhatsApp)', () => {
    const body = {
      customerName: 'Cliente',
      fulfillment: 'delivery',
      addressText: 'Rua A, 10',
      items: [{ name: 'Quero uma pizza', quantity: 1, unitPrice: 0 }],
      totalPending: true
    };
    expect(parseStaffOrder(body, catalog)).toHaveProperty('error');
    expect(parseStaffOrder(body, catalog, { allowPendingTotal: true })).toMatchObject({
      value: { totalPending: true, total: 0, addressText: 'Rua A, 10' }
    });
  });

  it('troca rótulo de pagamento desconhecido por "a confirmar"', () => {
    const parsed = parseStaffOrder(
      {
        customerName: 'Ana',
        fulfillment: 'pickup',
        items: [{ name: 'Pizza', quantity: 1, unitPrice: 40 }],
        paymentLabel: '<script>'
      },
      catalog
    );
    expect(parsed).toMatchObject({ value: { paymentLabel: 'Pagamento a confirmar', payment: 'pix' } });
    expect(paymentKind('Dinheiro')).toBe('cash');
  });

  it('numera os pedidos por estabelecimento, em uma sequência só', () => {
    const orders = [
      { businessId: 'b1', orderNumber: 2003 },
      { businessId: 'b2', orderNumber: 2500 }
    ] as StorefrontOrder[];
    expect(nextOrderNumber(orders, 'b1')).toBe(2004);
    expect(nextOrderNumber(orders, 'b3')).toBe(2001);
  });
});

describe('pedido da equipe com complementos', () => {
  it('guarda as escolhas e a observação de cada item, sem lixo', () => {
    const parsed = parseStaffOrder(
      {
        customerName: 'João',
        customerPhone: '',
        fulfillment: 'pickup',
        deliveryFee: 0,
        paymentLabel: 'Pix',
        items: [
          {
            productId: 'calabresa',
            name: 'Pizza Calabresa',
            quantity: 1,
            unitPrice: 59.9,
            note: ' sem cebola ',
            options: [
              { groupId: 'tam', group: 'Tamanho', optionId: 'g', name: 'Grande', price: 10 },
              { groupId: 'add', group: 'Adicionais', optionId: 'bc', name: 'Borda', price: 8, quantity: 2 },
              { name: '' },
              'lixo',
              { name: 'Bacon', price: -4 }
            ]
          }
        ]
      },
      catalog
    );
    expect('value' in parsed).toBe(true);
    if ('value' in parsed) {
      expect(parsed.value.items[0]).toMatchObject({ unitPrice: 59.9, total: 59.9, note: 'sem cebola' });
      expect(parsed.value.items[0].options).toEqual([
        { groupId: 'tam', group: 'Tamanho', optionId: 'g', name: 'Grande', price: 10 },
        { groupId: 'add', group: 'Adicionais', optionId: 'bc', name: 'Borda', price: 8, quantity: 2 },
        { groupId: '', group: '', optionId: '', name: 'Bacon', price: 0 }
      ]);
    }
  });
});
