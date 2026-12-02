import { describe, expect, it } from 'vitest';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import type { StorefrontOrder, WhatsAppMessage } from '../../types';
import {
  countdownText,
  draftFromOrder,
  legacyOrderPayload,
  looksLikeWhatsAppOrder,
  matchesOrderSearch,
  moveOrderToStage,
  nextStageOf,
  stageActionLabel,
  occupiedTables,
  orderFulfillment,
  ordersByPhone,
  pendingLegacyOrders,
  storefrontOrder,
  whatsappOrderPayload
} from './orders';
import { DEFAULT_PREP_TIMES, type PdvOrder } from './types';

const prep = DEFAULT_PREP_TIMES;

const serverOrder = (patch: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id: 'srv-1',
  publicToken: 't',
  businessId: 'b1',
  orderNumber: 2004,
  source: 'pdv',
  customerName: 'Maria',
  customerPhone: '(21) 99999-0000',
  fulfillment: 'pickup',
  items: [{ productId: 'calabresa', name: 'Pizza Calabresa', quantity: 2, unitPrice: 49.9, total: 99.8 }],
  subtotal: 99.8,
  deliveryFee: 0,
  total: 99.8,
  payment: 'pix',
  status: 'waiting',
  createdAt: '2026-10-22T20:00:00.000Z',
  updatedAt: '2026-10-22T20:00:00.000Z',
  ...patch
});

const localOrder = (patch: Partial<PdvOrder> = {}): PdvOrder => ({
  id: 2004,
  customer: 'Maria',
  customerOrders: 1,
  phone: '(21) 99999-0000',
  address: 'Retirada no balcão',
  items: ['2x Pizza'],
  total: 'R$ 99,80',
  payment: 'Pix',
  time: '20:00',
  stage: 'waiting',
  ...patch
});

const catalog = [
  { id: 'calabresa', name: 'Pizza Calabresa', price: 49.9, category: 'Pizzas', description: '', available: true }
] as MenuCatalogProduct[];

describe('etapas e prazos', () => {
  it('avança na ordem e termina em finalizado', () => {
    expect(nextStageOf('waiting')).toBe('preparing');
    expect(nextStageOf('preparing')).toBe('ready');
    expect(nextStageOf('ready', 'delivery')).toBe('delivery');
    expect(nextStageOf('delivery')).toBe('finished');
    expect(nextStageOf('finished')).toBeUndefined();
  });

  it('retirada e mesa vão de pronto direto para finalizado', () => {
    expect(nextStageOf('ready', 'pickup')).toBe('finished');
    expect(nextStageOf('ready', 'table')).toBe('finished');
  });

  it('mostra o tempo que falta e, depois do prazo, o atraso', () => {
    expect(countdownText(90_000, 0)).toBe('01:30');
    expect(countdownText(0, 125_000)).toBe('02:05');
    expect(countdownText(0, 135 * 60_000)).toBe('2h 15min');
    expect(countdownText(0, 2069 * 60_000)).toBe('1 dia');
  });

  it('inicia o prazo de preparo ao mover para "em preparo" e põe o pedido no topo', () => {
    const orders = [localOrder({ id: 1 }), localOrder({ id: 2, fulfillment: 'delivery', address: 'Rua A' })];
    const moved = moveOrderToStage(orders, 2, 'preparing', prep, 1_000_000);
    expect(moved.map((order) => order.id)).toEqual([2, 1]);
    expect(moved[0]).toMatchObject({
      stage: 'preparing',
      preparingStartedAt: 1_000_000,
      prepDeadlineAt: 1_000_000 + prep.deliveryMax * 60_000
    });
  });

  it('não mexe nos prazos nas outras etapas e ignora pedido inexistente', () => {
    const orders = [localOrder({ id: 1 })];
    expect(moveOrderToStage(orders, 1, 'delivery', prep)[0].prepDeadlineAt).toBeUndefined();
    expect(moveOrderToStage(orders, 99, 'delivery', prep)).toBe(orders);
  });
});

describe('forma de atendimento', () => {
  it('usa o campo salvo e, nos pedidos antigos, deduz pelo endereço', () => {
    expect(orderFulfillment(localOrder({ fulfillment: 'table' }))).toBe('table');
    expect(orderFulfillment(localOrder({ tableNumber: 3, fulfillment: undefined }))).toBe('table');
    expect(orderFulfillment(localOrder({ fulfillment: undefined }))).toBe('pickup');
    expect(orderFulfillment(localOrder({ fulfillment: undefined, address: 'Rua das Flores, 10' }))).toBe('delivery');
  });
});

describe('busca no quadro', () => {
  const order = localOrder({ id: 2004, customer: 'José Álvares', phone: '(21) 99999-0000' });

  it('acha por nome sem diferenciar acento nem maiúscula', () => {
    expect(matchesOrderSearch(order, 'jose alvares')).toBe(true);
  });

  it('acha por número, com ou sem "#" e "pedido"', () => {
    expect(matchesOrderSearch(order, '#2004')).toBe(true);
    expect(matchesOrderSearch(order, 'pedido 2004')).toBe(true);
    expect(matchesOrderSearch(order, '2005')).toBe(false);
  });

  it('acha por telefone ignorando a formatação', () => {
    expect(matchesOrderSearch(order, '21999990000')).toBe(true);
    expect(matchesOrderSearch(order, '')).toBe(true);
  });
});

describe('pedido do servidor no quadro', () => {
  it('mostra retirada, mesa e entrega no endereço', () => {
    expect(storefrontOrder(serverOrder(), prep).address).toBe('Retirada no balcão');
    expect(storefrontOrder(serverOrder({ fulfillment: 'table', tableNumber: 7 }), prep).address).toBe('Mesa 7');
    const delivery = storefrontOrder(
      serverOrder({
        fulfillment: 'delivery',
        address: {
          cep: '22780580',
          street: 'Rua São Jorge',
          number: '400',
          complement: 'Casa 2',
          neighborhood: 'Centro',
          city: 'Rio de Janeiro',
          state: 'RJ'
        }
      }),
      prep
    );
    expect(delivery.address).toBe('Rua São Jorge, 400 · Centro · Rio de Janeiro/RJ');
    expect(delivery.complement).toBe('Casa 2');
  });

  it('mostra o pagamento como o atendente registrou, ou deduz do tipo', () => {
    expect(storefrontOrder(serverOrder({ paymentLabel: 'Cartão na entrega' }), prep).payment).toBe('Cartão na entrega');
    expect(storefrontOrder(serverOrder({ payment: 'cash', changeFor: 150 }), prep).payment).toContain('troco para');
    expect(storefrontOrder(serverOrder({ payment: 'pix' }), prep).payment).toBe('Pix');
  });

  it('calcula o prazo de preparo a partir do momento do aceite', () => {
    const accepted = '2026-10-22T20:10:00.000Z';
    const card = storefrontOrder(
      serverOrder({ status: 'preparing', acceptedAt: accepted, fulfillment: 'pickup' }),
      prep
    );
    expect(card.prepDeadlineAt).toBe(new Date(accepted).getTime() + prep.counterMax * 60_000);
    expect(storefrontOrder(serverOrder({ status: 'waiting' }), prep).prepDeadlineAt).toBeUndefined();
  });

  it('mostra "A confirmar" quando o valor ainda não foi confirmado e trata cancelado como finalizado', () => {
    expect(storefrontOrder(serverOrder({ totalPending: true, total: 0 }), prep).total).toBe('A confirmar');
    expect(storefrontOrder(serverOrder({ status: 'cancelled' }), prep).stage).toBe('finished');
  });

  it('conta quantos pedidos cada telefone já fez', () => {
    const orders = [
      serverOrder({ id: 'a' }),
      serverOrder({ id: 'b', customerPhone: '21 99999 0000' }),
      serverOrder({ id: 'c', customerPhone: '(21) 98888-7777' })
    ];
    const countFor = ordersByPhone(orders);
    expect(countFor(orders[0])).toBe(2);
    expect(countFor(orders[2])).toBe(1);
  });
});

describe('pedidos pelo WhatsApp', () => {
  const message = (text: string): WhatsAppMessage => ({
    id: 'wamid-1',
    providerId: 'p1',
    businessId: 'b1',
    direction: 'incoming',
    from: '5521977776666',
    to: 'business',
    text,
    status: 'received',
    createdAt: '2026-10-22T20:00:00.000Z'
  });

  it('reconhece mensagens que parecem pedido', () => {
    expect(looksLikeWhatsAppOrder('Quero uma pizza de calabresa')).toBe(true);
    expect(looksLikeWhatsAppOrder('Qual o horário de vocês?')).toBe(false);
    expect(looksLikeWhatsAppOrder('Pedido: 2 pizzas\nTotal: R$ 100,00')).toBe(true);
    expect(looksLikeWhatsAppOrder('2x X-Bacon e 1 coca')).toBe(true);
  });

  it('acompanhar, cobrar ou reclamar de um pedido não vira pedido novo', () => {
    for (const texto of [
      'Quero acompanhar meu pedido #1',
      'Cadê meu pedido?',
      'meu pedido já saiu?',
      'o pedido está demorando',
      'quero cancelar o pedido da pizza',
      'veio errado o pedido',
      'qual a previsão do pedido?'
    ])
      expect(looksLikeWhatsAppOrder(texto), texto).toBe(false);
  });

  it('lê o valor com milhar e a forma de pagamento da mensagem', () => {
    const payload = whatsappOrderPayload(
      message('Pedido: 2 pizzas\nTotal: R$ 1.299,90\nPagamento: pix\nEndereço: Rua A, 10'),
      'waiting'
    );
    expect(payload).toMatchObject({
      externalId: 'wamid-1',
      source: 'whatsapp',
      paymentLabel: 'Pix',
      fulfillment: 'delivery',
      addressText: 'Endereço: Rua A, 10',
      totalPending: false
    });
    expect(payload.items[0].unitPrice).toBe(1299.9);
  });

  it('marca como "a confirmar" quando a mensagem não traz valor e detecta retirada', () => {
    const payload = whatsappOrderPayload(message('Quero uma pizza, vou retirar no balcão'), 'preparing');
    expect(payload).toMatchObject({ totalPending: true, fulfillment: 'pickup', status: 'preparing' });
    expect(payload.addressText).toBeUndefined();
  });
});

describe('pedidos antigos do navegador', () => {
  it('descarta os de exemplo, os finalizados e os que já estão no servidor', () => {
    const pending = pendingLegacyOrders([
      localOrder({ id: 1048, customer: 'Mariana Costa' }),
      localOrder({ id: 1050, customer: 'Cliente Real' }),
      localOrder({ id: 1051, customer: 'Já Enviado', storefrontOrderId: 'x' }),
      localOrder({ id: 1052, customer: 'Antigo', stage: 'finished' })
    ]);
    expect(pending.map((order) => order.customer)).toEqual(['Cliente Real']);
  });

  it('divide o subtotal pela quantidade quando fecha em centavos', () => {
    const payload = legacyOrderPayload(localOrder({ items: ['2 Pizza Calabresa'], subtotal: 99.8 }));
    expect(payload.items).toEqual([{ name: 'Pizza Calabresa', quantity: 2, unitPrice: 49.9 }]);
  });

  it('mantém o valor total quando não dá para dividir e leva a observação', () => {
    const payload = legacyOrderPayload(localOrder({ items: ['3 Esfiha', 'Obs.: sem cebola'], subtotal: 10 }));
    expect(payload.items).toEqual([{ name: '3x Esfiha', quantity: 1, unitPrice: 10 }]);
    expect(payload.note).toBe('sem cebola');
  });

  it('marca como a confirmar quando o pedido antigo não tinha subtotal', () => {
    expect(legacyOrderPayload(localOrder({ subtotal: undefined })).totalPending).toBe(true);
  });
});

describe('mesas', () => {
  it('considera ocupada a primeira comanda aberta de cada mesa', () => {
    const occupied = occupiedTables([
      localOrder({ id: 1, tableNumber: 3, customer: 'A' }),
      localOrder({ id: 2, tableNumber: 3, customer: 'B' }),
      localOrder({ id: 3, tableNumber: 4, stage: 'finished' }),
      localOrder({ id: 4 })
    ]);
    expect([...occupied.keys()]).toEqual([3]);
    expect(occupied.get(3)?.customer).toBe('A');
  });
});

describe('edição de pedido', () => {
  it('devolve ao carrinho o que é do cardápio pelo preço de hoje e preserva o resto como avulso', () => {
    const draft = draftFromOrder(
      localOrder({
        lineItems: [
          { productId: 'calabresa', name: 'Pizza Calabresa', quantity: 2, unitPrice: 49.9, total: 99.8 },
          { productId: 'calabresa', name: 'Pizza Calabresa (promo)', quantity: 1, unitPrice: 30, total: 30 },
          { productId: '', name: 'Borda extra', quantity: 3, unitPrice: 5, total: 15 }
        ]
      }),
      catalog
    );
    expect(draft.cart).toEqual({ calabresa: 2 });
    expect(draft.extraItems.map((item) => [item.name, item.price])).toEqual([
      ['Pizza Calabresa (promo)', 30],
      ['3x Borda extra', 15]
    ]);
  });

  it('carrega entrega com endereço e taxa', () => {
    const draft = draftFromOrder(
      localOrder({
        fulfillment: 'delivery',
        address: 'x',
        deliveryFee: 8,
        note: 'sem cebola',
        deliveryAddress: {
          cep: '22780580',
          street: 'Rua São Jorge',
          number: '400',
          complement: '',
          neighborhood: 'Centro',
          city: 'Rio',
          state: 'RJ'
        }
      }),
      catalog
    );
    expect(draft).toMatchObject({
      fulfillment: 'delivery',
      address: 'Rua São Jorge',
      addressNumber: '400',
      cep: '22780580',
      state: 'RJ',
      deliveryFee: 8,
      note: 'sem cebola'
    });
    expect(draft.deliveryFeedback).toContain('8,00');
  });

  it('carrega mesa sem endereço nem taxa', () => {
    const draft = draftFromOrder(
      localOrder({ fulfillment: 'table', tableNumber: 5, address: 'Mesa 5', deliveryFee: 8 }),
      catalog
    );
    expect(draft).toMatchObject({
      fulfillment: 'table',
      selectedTable: 5,
      address: '',
      deliveryFee: null,
      deliveryFeedback: ''
    });
  });
});

describe('botão de cada etapa', () => {
  const base = {
    id: 1,
    customer: 'Ana',
    customerOrders: 1,
    phone: '',
    address: '',
    items: [],
    total: '',
    payment: '',
    time: ''
  };
  it('o texto do botão acompanha a etapa e o tipo do pedido', () => {
    expect(stageActionLabel({ ...base, stage: 'waiting' })).toBe('Aceitar pedido');
    expect(stageActionLabel({ ...base, stage: 'preparing' })).toBe('Pedido pronto');
    expect(stageActionLabel({ ...base, stage: 'ready', fulfillment: 'delivery' })).toBe('Saiu para entrega');
    expect(stageActionLabel({ ...base, stage: 'ready', fulfillment: 'pickup' })).toBe('Cliente retirou');
    expect(stageActionLabel({ ...base, stage: 'ready', fulfillment: 'table', tableNumber: 3 })).toBe('Servido na mesa');
    expect(stageActionLabel({ ...base, stage: 'delivery' })).toBe('Pedido entregue');
    expect(stageActionLabel({ ...base, stage: 'finished' })).toBe('');
    expect(stageActionLabel({ ...base, stage: 'preparing', cancelled: true })).toBe('');
  });
});
