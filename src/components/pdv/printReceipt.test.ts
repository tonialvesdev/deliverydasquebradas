import { describe, expect, it } from 'vitest';
import { paymentBlock, receiptHtml } from './printReceipt';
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
  paymentMethod: 'cash',
  changeFor: 100,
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
  it('traz número, data e hora, origem, cliente, endereço, itens, observação e valores', () => {
    const html = sem(receiptHtml(pedido, 'Pizzaria Bella'));
    for (const trecho of [
      'PEDIDO #2001',
      '05/11/2026',
      '12:30',
      'WhatsApp',
      'Ana',
      '5521988887777',
      'Rua A, 10',
      'Apto 2',
      '2x Pizza Calabresa',
      'Sem cebola',
      'R$ 80,00',
      'Taxa de entrega',
      'R$ 7,50',
      'R$ 87,50',
      'ENTREGA'
    ])
      expect(html).toContain(trecho);
    expect(html).not.toContain('REIMPRESSÃO');
  });

  it('itens com adicionais, preço e observação do item', () => {
    const html = sem(
      receiptHtml(
        {
          ...pedido,
          lineItems: [
            {
              productId: 'p',
              name: 'Pizza Grande',
              quantity: 2,
              unitPrice: 50,
              total: 100,
              note: 'Bem assada',
              options: [{ groupId: 'g', group: 'Borda', optionId: 'b', name: 'Borda de catupiry', price: 8 }]
            }
          ]
        },
        'Pizzaria'
      )
    );
    expect(html).toContain('2x Pizza Grande');
    expect(html).toContain('R$ 100,00');
    expect(html).toContain('+ Borda de catupiry (+R$ 8,00)');
    expect(html).toContain('OBS: Bem assada');
  });

  it('dinheiro: cobrar do cliente e quanto de troco levar', () => {
    const html = sem(receiptHtml(pedido, 'Pizzaria'));
    expect(html).toContain('COBRAR DO CLIENTE');
    expect(html).toContain('Cliente paga com');
    expect(html).toContain('R$ 100,00');
    expect(html).toContain('LEVAR DE TROCO');
    expect(html).toContain('R$ 12,50');
    expect(paymentBlock({ ...pedido, changeFor: undefined }, 87.5)).toMatchObject({
      kind: 'charge',
      footer: 'Sem troco'
    });
  });

  it('cartão: cobrar e levar a maquininha', () => {
    const html = sem(receiptHtml({ ...pedido, paymentMethod: 'card', payment: 'Cartão na entrega' }, 'Pizzaria'));
    expect(html).toContain('COBRAR DO CLIENTE');
    expect(html).toContain('Pagamento: CARTÃO');
    expect(html).toContain('LEVAR A MAQUININHA');
    expect(html).not.toContain('TROCO');
  });

  it('Pix online pago: não cobrar', () => {
    const html = sem(
      receiptHtml({ ...pedido, paymentMethod: 'pix', payment: 'Pix', paidAt: '2026-11-05T15:31:00.000Z' }, 'Pizzaria', {
        reprint: true
      })
    );
    expect(html).toContain('PAGO ONLINE · PIX');
    expect(html).toContain('NÃO COBRAR DO CLIENTE');
    expect(html).not.toContain('class="band">COBRAR');
    expect(html).toContain('REIMPRESSÃO');
  });

  it('pagamento a confirmar não vira Pix', () => {
    const html = receiptHtml({ ...pedido, paymentMethod: 'pix', payment: 'Pagamento a confirmar' }, 'Pizzaria');
    expect(html).toContain('Pagamento: A CONFIRMAR');
    expect(html).not.toContain('CONFERIR O PIX');
  });

  it('retirada não mostra endereço nem taxa', () => {
    const html = receiptHtml({ ...pedido, fulfillment: 'pickup', deliveryFee: 0 }, 'Pizzaria');
    expect(html).toContain('RETIRADA NO BALCÃO');
    expect(html).not.toContain('Rua A');
    expect(html).not.toContain('Taxa de entrega');
  });

  it('logo só entra se for imagem embutida', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(receiptHtml(pedido, 'P', { logo: png })).toContain(`src="${png}"`);
    expect(receiptHtml(pedido, 'P', { logo: 'https://site.com/x.png' })).not.toContain('<img');
    expect(receiptHtml(pedido, 'P', { logo: 'data:image/png;base64,"><script>' })).not.toContain('<img');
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
