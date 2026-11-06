import { describe, expect, it } from 'vitest';
import { receiptHtml } from './printReceipt';
import type { PdvOrder } from './types';

const pedido = {
  id: 2001,
  customer: 'Ana',
  customerOrders: 1,
  phone: '5521988887777',
  address: 'Rua A, 10 · Centro · Rio/RJ',
  complement: 'Apto 2',
  items: ['2x Pizza Calabresa'],
  total: 'R$ 87,50',
  payment: 'Dinheiro · troco para R$ 100,00',
  time: '12:00',
  stage: 'preparing',
  source: 'WhatsApp',
  subtotal: 80,
  deliveryFee: 7.5,
  fulfillment: 'delivery',
  createdAt: '2026-11-05T15:30:00.000Z',
  note: 'Sem cebola'
} as PdvOrder;

const sem = (html: string) => html.replace(/ /g, ' ');

describe('comanda', () => {
  it('traz número, data e hora, origem, cliente, endereço, itens, observação, valores e pagamento', () => {
    const html = sem(receiptHtml(pedido, 'Pizzaria Bella'));
    for (const trecho of [
      'Pedido 2001',
      '05/11/2026',
      '12:30',
      'WhatsApp',
      'Ana',
      '5521988887777',
      'Rua A, 10',
      'Apto 2',
      '2x Pizza Calabresa',
      'Sem cebola',
      'Subtotal: R$ 80,00',
      'Taxa de entrega: R$ 7,50',
      'R$ 87,50',
      'troco para R$ 100,00'
    ])
      expect(html).toContain(trecho);
    expect(html).not.toContain('REIMPRESSÃO');
  });

  it('marca a reimpressão e o pedido já pago', () => {
    const html = receiptHtml({ ...pedido, paidAt: '2026-11-05T15:31:00.000Z' }, 'Pizzaria', { reprint: true });
    expect(html).toContain('REIMPRESSÃO');
    expect(html).toContain('(PAGO)');
  });

  it('retirada não mostra endereço nem taxa', () => {
    const html = receiptHtml({ ...pedido, fulfillment: 'pickup', deliveryFee: 0 }, 'Pizzaria');
    expect(html).not.toContain('Endereço:');
    expect(html).not.toContain('Taxa de entrega');
  });

  it('o que o cliente escreve não vira HTML', () => {
    const html = receiptHtml(
      { ...pedido, customer: '<img src=x onerror=alert(1)>', note: '<script>x</script>' },
      'Pizzaria'
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script>');
  });
});
