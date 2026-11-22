import type { PdvOrder } from '../pdv/types';

const item = (quantity: number, name: string, total: number, options: string[] = [], note?: string) => ({
  productId: name,
  name,
  quantity,
  unitPrice: total / quantity,
  total,
  options: options.map((option, index) => {
    const [label, price] = option.split('|');
    return { groupId: 'g', group: 'Opções', optionId: `${name}-${index}`, name: label, price: Number(price) || 0 };
  }),
  note
});

const base = {
  customerOrders: 1,
  stage: 'preparing',
  time: '19:42',
  items: []
} as const;

/** Pedidos de exemplo da tela Impressora: a prévia e o teste mostram os três jeitos de pagamento. */
export const COMANDA_EXEMPLOS: { id: string; label: string; order: PdvOrder }[] = [
  {
    id: 'dinheiro',
    label: 'Dinheiro',
    order: {
      ...base,
      items: [],
      id: 1031,
      customer: 'João Pereira da Silva',
      phone: '(11) 98765-4321',
      address: 'Rua das Acácias, 1.250',
      source: 'Site',
      fulfillment: 'delivery',
      createdAt: '2026-11-22T22:42:00.000Z',
      lineItems: [
        item(
          2,
          'Pizza Grande Calabresa',
          109.8,
          ['Metade Calabresa / Metade Portuguesa', 'Borda de catupiry|8'],
          'Bem assada'
        ),
        item(1, 'Pizza Média Frango c/ Catupiry', 46.9, ['Sem cebola']),
        item(3, 'X-Bacon Artesanal', 89.7, ['Ponto da carne: ao ponto', 'Adicional de cheddar|4']),
        item(2, 'Porção de Batata Frita 500g', 59.8, ['Molho cheddar e bacon']),
        item(1, 'Pudim de Leite Condensado', 14.9),
        item(2, 'Refrigerante 2L Guaraná', 25.8),
        item(4, 'Cerveja Lata 350ml', 27.6)
      ],
      deliveryAddress: {
        cep: '04567-120',
        street: 'Rua das Acácias',
        number: '1.250',
        complement: 'Casa 2, portão azul · ao lado da padaria',
        neighborhood: 'Jardim São José',
        city: 'São Paulo',
        state: 'SP'
      },
      subtotal: 374.5,
      deliveryFee: 8,
      discount: 20,
      couponCode: 'BEMVINDO',
      total: 'R$ 362,50',
      payment: 'Dinheiro · troco para R$ 400,00',
      paymentMethod: 'cash',
      changeFor: 400
    }
  },
  {
    id: 'cartao',
    label: 'Cartão',
    order: {
      ...base,
      items: [],
      id: 1032,
      customer: 'Ana Beatriz Gonçalves',
      phone: '(11) 91234-5678',
      address: 'Av. Paulista, 2.000',
      source: 'WhatsApp',
      fulfillment: 'delivery',
      createdAt: '2026-11-22T22:55:00.000Z',
      lineItems: [
        item(1, 'Combo Família (4 lanches + 2 porções)', 149.9, [
          'Lanches: 2 X-Salada, 1 X-Egg, 1 X-Tudo',
          'Porções: Batata e Mandioca',
          'Bebida: Coca-Cola 2L'
        ]),
        item(2, 'Temaki Salmão Completo', 69.8, ['Com cream cheese', 'Sem cebolinha']),
        item(1, 'Yakisoba Grande de Frango', 52.9),
        item(3, 'Açaí 500ml', 68.7, ['Granola, banana e leite em pó', 'Leite condensado|2'], 'Mandar colher'),
        item(2, 'Suco Natural de Laranja 500ml', 23.8, ['Sem açúcar'])
      ],
      deliveryAddress: {
        cep: '01310-200',
        street: 'Av. Paulista',
        number: '2.000',
        complement: 'Apto 154, bloco B · Interfone 154',
        neighborhood: 'Bela Vista',
        city: 'São Paulo',
        state: 'SP'
      },
      subtotal: 365.1,
      deliveryFee: 10,
      total: 'R$ 375,10',
      payment: 'Cartão na entrega',
      paymentMethod: 'card'
    }
  },
  {
    id: 'pix',
    label: 'Pix online',
    order: {
      ...base,
      items: [],
      id: 1033,
      customer: 'Carlos Eduardo Mendonça',
      phone: '(11) 99876-5432',
      address: 'Retirada no balcão',
      source: 'Site',
      fulfillment: 'pickup',
      createdAt: '2026-11-22T23:03:00.000Z',
      lineItems: [
        item(2, 'Pizza Gigante Quatro Queijos', 139.8, ['Borda de cheddar|10']),
        item(1, 'Pizza Doce Brigadeiro com Morango', 54.9),
        item(2, 'Esfiha Aberta de Carne (10 un.)', 59.8),
        item(1, 'Lasanha à Bolonhesa 1kg', 64.9, [], 'Caprichar no queijo'),
        item(3, 'Refrigerante Lata 350ml', 20.7, ['2 Coca-Cola, 1 Guaraná Zero']),
        item(1, 'Petit Gâteau com Sorvete', 24.9)
      ],
      note: 'Retira às 20:30',
      subtotal: 365,
      total: 'R$ 365,00',
      payment: 'Pix',
      paymentMethod: 'pix',
      pixStatus: 'paid',
      paidAt: '2026-11-22T23:03:30.000Z'
    }
  }
];
