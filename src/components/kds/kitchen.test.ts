import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../types';
import { DEFAULT_PREP_TIMES } from '../pdv/types';
import { elapsedText, kitchenQueue, pruneChecked, recentlyReady, timerText, urgencyOf } from './kitchen';

const base = Date.parse('2026-10-23T20:00:00Z');
const minutos = (n: number) => n * 60_000;

function pedido(parcial: Partial<StorefrontOrder>): StorefrontOrder {
  return {
    id: 'p1',
    publicToken: 't',
    businessId: 'b',
    orderNumber: 1,
    customerName: 'Ana',
    customerPhone: '',
    fulfillment: 'delivery',
    items: [{ productId: 'x', name: 'Pizza', quantity: 2, unitPrice: 40, total: 80 }],
    subtotal: 80,
    deliveryFee: 0,
    total: 80,
    payment: 'pix',
    status: 'preparing',
    createdAt: new Date(base).toISOString(),
    updatedAt: new Date(base).toISOString(),
    ...parcial
  };
}

describe('fila da cozinha', () => {
  it('mostra só pedidos em preparo, do prazo mais apertado para o mais folgado', () => {
    const fila = kitchenQueue(
      [
        pedido({ id: 'entrega', orderNumber: 10, fulfillment: 'delivery', acceptedAt: new Date(base).toISOString() }),
        pedido({
          id: 'mesa',
          orderNumber: 11,
          fulfillment: 'table',
          tableNumber: 4,
          acceptedAt: new Date(base + minutos(5)).toISOString()
        }),
        pedido({ id: 'novo', orderNumber: 12, status: 'waiting' }),
        pedido({ id: 'pronto', orderNumber: 13, status: 'delivery' })
      ],
      DEFAULT_PREP_TIMES
    );

    // Mesa: 40 min de balcão a partir de +5 → +45; entrega: 90 min → +90.
    expect(fila.map((item) => item.id)).toEqual(['mesa', 'entrega']);
    expect(fila[0]).toMatchObject({ service: 'Mesa 4', deadline: base + minutos(45) });
    expect(fila[1]).toMatchObject({
      service: 'Delivery',
      deadline: base + minutos(90),
      items: [{ quantity: 2, name: 'Pizza' }]
    });
  });

  it('destaca observação e ignora observação vazia', () => {
    const [com, sem] = kitchenQueue(
      [
        pedido({ id: 'a', orderNumber: 1, note: '  sem cebola ' }),
        pedido({
          id: 'b',
          orderNumber: 2,
          note: '   ',
          fulfillment: 'pickup',
          acceptedAt: new Date(base + minutos(60)).toISOString()
        })
      ],
      DEFAULT_PREP_TIMES
    );
    expect(com.note).toBe('sem cebola');
    expect(sem.note).toBeUndefined();
  });

  it('classifica o prazo e mostra o tempo restante ou o atraso', () => {
    expect(urgencyOf({ deadline: base + minutos(10) }, base)).toBe('ok');
    expect(urgencyOf({ deadline: base + minutos(4) }, base)).toBe('soon');
    expect(urgencyOf({ deadline: base }, base)).toBe('late');
    expect(timerText(base + 125_000, base)).toBe('02:05');
    expect(timerText(base - 61_000, base)).toBe('01:01');
    expect(elapsedText(base, base + 30_000)).toBe('agora');
    expect(elapsedText(base, base + minutos(12))).toBe('há 12 min');
    expect(elapsedText(base, base + minutos(135))).toBe('há 2h 15min');
    expect(elapsedText(base, base + minutos(3499))).toBe('há 2 dias');
    expect(timerText(base, base + minutos(3459))).toBe('2 dias');
  });
});

describe('prontos', () => {
  it('lista os prontos da última meia hora, o mais recente primeiro', () => {
    const prontos = recentlyReady(
      [
        pedido({
          id: 'antigo',
          orderNumber: 1,
          status: 'delivery',
          updatedAt: new Date(base - minutos(40)).toISOString()
        }),
        pedido({ id: 'a', orderNumber: 2, status: 'delivery', updatedAt: new Date(base - minutos(10)).toISOString() }),
        pedido({
          id: 'b',
          orderNumber: 3,
          status: 'delivery',
          fulfillment: 'pickup',
          updatedAt: new Date(base - minutos(2)).toISOString()
        }),
        pedido({ id: 'c', orderNumber: 4, status: 'finished' })
      ],
      base
    );
    expect(prontos.map((item) => item.id)).toEqual(['b', 'a']);
    expect(prontos[0].service).toBe('Retirada');
  });

  it('esquece os itens riscados de pedidos que saíram da fila', () => {
    const fila = kitchenQueue([pedido({ id: 'fica' })], DEFAULT_PREP_TIMES);
    expect(pruneChecked({ fica: [0], saiu: [1, 2] }, fila)).toEqual({ fica: [0] });
  });
});
