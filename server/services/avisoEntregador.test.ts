import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../src/types';
import { courierDeliveryMessage } from './avisoEntregador';

const pedido = (extra: Partial<StorefrontOrder> = {}): StorefrontOrder =>
  ({
    id: 'p1',
    businessId: 'b',
    orderNumber: 2013,
    ticketNumber: 1,
    status: 'preparing',
    customerName: 'Victória',
    customerPhone: '5522988723185',
    fulfillment: 'delivery',
    address: {
      cep: '22710240',
      street: 'Rua Dom Maurício',
      number: '95',
      complement: 'casa 2',
      neighborhood: 'Curicica',
      city: 'Rio de Janeiro',
      state: 'RJ'
    },
    items: [
      {
        productId: 'a',
        name: 'Açaí 700 ml',
        quantity: 1,
        unitPrice: 36,
        options: [
          { groupId: 'g', group: 'Complementos', optionId: 'o1', name: 'Granola', price: 0 },
          { groupId: 'g', group: 'Complementos', optionId: 'o2', name: 'Leite em pó', price: 0 }
        ]
      }
    ],
    subtotal: 30,
    deliveryFee: 6,
    total: 36,
    payment: 'cash',
    changeFor: 50,
    note: 'Tocar o interfone',
    createdAt: '2026-11-26T06:31:00.000Z',
    updatedAt: '2026-11-26T06:31:00.000Z',
    ...extra
  }) as StorefrontOrder;

describe('dados da entrega para o entregador', () => {
  it('leva cliente, telefone, endereço com mapa, itens, observação, o que cobrar e o troco', () => {
    const texto = courierDeliveryMessage(pedido(), 'Açaí do Tanque', 'https://deliverydasquebradas.maispedidoai.tech/entregador/abc');
    expect(texto).toContain('Entrega do pedido #1 – Açaí do Tanque');
    expect(texto).toContain('👤 Victória');
    expect(texto).toContain('📞 (22) 98872-3185');
    expect(texto).toContain('📍 Rua Dom Maurício, 95 – Curicica, Rio de Janeiro/RJ');
    expect(texto).toContain('Complemento: casa 2');
    expect(texto).toContain('https://www.google.com/maps/search/?api=1&query=Rua%20Dom%20Maur%C3%ADcio');
    expect(texto).toContain('• 1x Açaí 700 ml (Complementos: Granola, Leite em pó)');
    expect(texto).toContain('Obs.: Tocar o interfone');
    expect(texto).toMatch(/Cobrar R\$\s36,00 – Dinheiro/);
    expect(texto).toMatch(/Troco para R\$\s50,00: levar R\$\s14,00/);
    expect(texto).toContain('https://deliverydasquebradas.maispedidoai.tech/entregador/abc');
  });

  it('pedido já pago: não cobrar; ponto do cardápio vira o link do mapa', () => {
    const texto = courierDeliveryMessage(
      pedido({
        payment: 'pix',
        paidAt: '2026-11-26T06:32:00.000Z',
        address: { ...pedido().address!, latitude: -22.945, longitude: -43.382 }
      }),
      'Loja'
    );
    expect(texto).toContain('✅ Já pago (Pix): não cobrar.');
    expect(texto).not.toContain('Cobrar');
    expect(texto).toContain('query=-22.945,-43.382');
    expect(texto).not.toContain('entregador/');
  });
});
