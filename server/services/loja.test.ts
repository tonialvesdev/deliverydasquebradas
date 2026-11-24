import { describe, expect, it } from 'vitest';
import type { Courier, StorefrontOrder } from '../../src/types';
import { couponUsage } from './couponUsage';
import { courierReport, parseCourier } from './couriers';
import { parseReview, summarizeReviews } from './satisfaction';

function pedido(parcial: Partial<StorefrontOrder>): StorefrontOrder {
  return {
    id: Math.random().toString(36),
    publicToken: 't',
    businessId: 'b',
    orderNumber: 1,
    customerName: 'Ana',
    customerPhone: '(21) 98888-1111',
    fulfillment: 'delivery',
    items: [],
    subtotal: 50,
    deliveryFee: 8,
    total: 58,
    payment: 'pix',
    status: 'finished',
    createdAt: '2026-10-23T20:00:00.000Z',
    updatedAt: '2026-10-23T20:00:00.000Z',
    ...parcial
  };
}

describe('uso de cupom', () => {
  it('conta usos da loja e do cliente, sem contar cancelados nem outras lojas', () => {
    const pedidos = [
      pedido({ couponCode: 'PROMO' }),
      pedido({ couponCode: 'PROMO', customerPhone: '21 97777-2222' }),
      pedido({ couponCode: 'PROMO', status: 'cancelled' }),
      pedido({ couponCode: 'PROMO', businessId: 'outra' }),
      pedido({ couponCode: 'OUTRO' })
    ];
    // customerOrders: todos os pedidos deste telefone na loja (para o cupom de primeira compra).
    expect(couponUsage(pedidos, 'b', 'PROMO', '21988881111')).toEqual({ uses: 2, customerUses: 1, customerOrders: 2 });
    expect(couponUsage(pedidos, 'b', 'PROMO')).toEqual({ uses: 2, customerUses: 0, customerOrders: 0 });
  });
});

describe('satisfação', () => {
  it('resume nota média, distribuição e comentários do período', () => {
    const resumo = summarizeReviews(
      [
        pedido({ orderNumber: 1, review: { rating: 5, comment: 'Ótimo', createdAt: '2026-10-20T10:00:00Z' } }),
        pedido({ orderNumber: 2, review: { rating: 4, createdAt: '2026-10-22T10:00:00Z' } }),
        pedido({ orderNumber: 3, review: { rating: 2, comment: 'Chegou frio', createdAt: '2026-10-23T10:00:00Z' } }),
        pedido({ orderNumber: 4, review: { rating: 1, createdAt: '2026-09-01T10:00:00Z' } }),
        pedido({ orderNumber: 5 })
      ],
      new Date('2026-10-01T00:00:00Z')
    );
    expect(resumo.count).toBe(3);
    expect(resumo.average).toBe(3.7);
    expect(resumo.distribution).toEqual([0, 1, 0, 1, 1]);
    expect(resumo.recent.map((item) => item.orderNumber)).toEqual([3, 2, 1]);
  });

  it('sem avaliações, a média fica vazia', () => {
    expect(summarizeReviews([], new Date(0))).toMatchObject({ count: 0, average: null });
  });

  it('valida a nota enviada pelo cliente', () => {
    expect(parseReview({ rating: 5, comment: '  Muito bom  ' })).toEqual({ rating: 5, comment: 'Muito bom' });
    expect(parseReview({ rating: 0 })).toHaveProperty('error');
    expect(parseReview({ rating: 4.5 })).toHaveProperty('error');
    expect(parseReview({ rating: '5' })).toHaveProperty('error');
  });
});

describe('entregadores', () => {
  const joao: Courier = {
    id: 'j',
    businessId: 'b',
    name: 'João',
    phone: '',
    vehicle: 'moto',
    paymentPerDelivery: 6,
    active: true,
    createdAt: '',
    updatedAt: ''
  };
  const maria: Courier = { ...joao, id: 'm', name: 'Maria', paymentPerDelivery: 5.5 };

  it('valida o cadastro', () => {
    expect(parseCourier({ name: 'João', phone: '(21) 98888-1111', vehicle: 'bike', paymentPerDelivery: 7 })).toEqual({
      value: { name: 'João', phone: '(21) 98888-1111', vehicle: 'bike', paymentPerDelivery: 7, active: true }
    });
    expect(parseCourier({ name: 'J' })).toHaveProperty('error');
    expect(parseCourier({ name: 'João', phone: '123' })).toHaveProperty('error');
    expect(parseCourier({ name: 'João', vehicle: 'avião' })).toMatchObject({ value: { vehicle: 'moto' } });
  });

  it('soma entregas, taxas e o valor a pagar por entregador no período', () => {
    const relatorio = courierReport(
      [
        pedido({ courierId: 'j' }),
        pedido({ courierId: 'j', deliveryFee: 10, total: 70 }),
        pedido({ courierId: 'm' }),
        pedido({ courierId: 'm', status: 'cancelled' }),
        pedido({ courierId: 'x', courierName: 'Pedro' }),
        pedido({}),
        pedido({ fulfillment: 'pickup', deliveryFee: 0 }),
        pedido({ courierId: 'j', createdAt: '2026-10-25T10:00:00Z' })
      ],
      [joao, maria],
      new Date('2026-10-23T00:00:00Z'),
      new Date('2026-10-24T00:00:00Z')
    );
    expect(relatorio.rows).toEqual([
      { courierId: 'j', name: 'João', deliveries: 2, deliveryFees: 18, ordersTotal: 128, payout: 12 },
      { courierId: 'm', name: 'Maria', deliveries: 1, deliveryFees: 8, ordersTotal: 58, payout: 5.5 },
      { courierId: 'x', name: 'Pedro', deliveries: 1, deliveryFees: 8, ordersTotal: 58, payout: 0 }
    ]);
    expect(relatorio.unassigned).toBe(1);
  });
});
