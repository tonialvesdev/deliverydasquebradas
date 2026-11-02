import { describe, expect, it } from 'vitest';
import { checkBusinessCoherence } from './coherence';
import type { Business, Customer, Order, Product } from '../../types';

const negocioBase: Business = {
  id: 'b1',
  userId: 'u1',
  name: 'Burger Teste',
  segment: 'Hamburgueria',
  city: 'São Paulo',
  state: 'SP',
  description: '',
  averageTicket: 50,
  monthlyRevenue: 50000,
  monthlyOrders: 1000,
  monthlyAdsInvestment: 3000,
  mainSalesChannel: 'iFood',
  secondarySalesChannels: ['WhatsApp'],
  instagram: '@burger',
  whatsapp: '',
  website: '',
  goal: 'Aumentar faturamento',
  createdAt: '',
  updatedAt: ''
};

const produto = (): Product => ({
  id: 'p1',
  businessId: 'b1',
  name: 'Combo',
  category: 'Combo',
  price: 50,
  cost: 20,
  active: true,
  salesVolume: 10,
  createdAt: ''
});
const cliente = (): Customer => ({
  id: 'c1',
  businessId: 'b1',
  name: 'A',
  phone: '1',
  totalOrders: 3,
  totalSpent: 150,
  averageTicket: 50,
  lastOrderAt: '',
  createdAt: ''
});
const pedido = (): Order => ({
  id: 'o1',
  businessId: 'b1',
  customerId: 'c1',
  total: 50,
  items: ['x'],
  channel: 'iFood',
  status: 'delivered',
  createdAt: new Date().toISOString()
});

/** Avisos de coerência entre números — separados do aviso de pouco movimento. */
const deNumeros = (negocio: Business) =>
  checkBusinessCoherence(negocio, [produto()], [cliente()], [pedido()]).filter(
    (problema) => !problema.message.includes('pedido')
  );

describe('conferência de coerência dos dados', () => {
  it('não aponta nada quando os números fecham', () => {
    expect(deNumeros(negocioBase)).toEqual([]);
  });

  it('aponta incoerência quando ticket × pedidos não bate com o faturamento', () => {
    // Ticket maior que a conta sustenta: o campo suspeito é o faturamento.
    const acima = checkBusinessCoherence({ ...negocioBase, averageTicket: 60 }, [produto()], [cliente()], [pedido()]);
    const receita = acima.find((problema) => problema.field === 'monthlyRevenue');
    expect(receita).toBeDefined();
    expect(receita!.severity).toBe('erro');
    expect(receita!.message).toContain('60.000');
    expect(receita!.message).toContain('50.000');
    expect(receita!.message).toContain('20%');
    expect(receita!.suggestion).toContain('60.000');

    // Ticket menor que a conta sustenta: aí o campo suspeito é o ticket.
    const abaixo = checkBusinessCoherence({ ...negocioBase, averageTicket: 35 }, [produto()], [cliente()], [pedido()]);
    const ticket = abaixo.find((problema) => problema.field === 'averageTicket');
    expect(ticket).toBeDefined();
    expect(ticket!.severity).toBe('atencao');
    expect(ticket!.suggestion).toContain('R$ 50');
  });

  it('classifica como erro quando o faturamento está abaixo do que o volume indica', () => {
    const problemas = checkBusinessCoherence(
      { ...negocioBase, monthlyRevenue: 30000 },
      [produto()],
      [cliente()],
      [pedido()]
    );
    const receita = problemas.find((problema) => problema.field === 'monthlyRevenue');
    expect(receita).toBeDefined();
    expect(receita!.severity).toBe('erro');
  });

  it('tolera diferença pequena de arredondamento', () => {
    const problemas = checkBusinessCoherence(
      { ...negocioBase, monthlyRevenue: 52000 },
      [produto()],
      [cliente()],
      [pedido()]
    );
    expect(problemas.find((problema) => problema.field === 'averageTicket')).toBeUndefined();
    expect(problemas.find((problema) => problema.field === 'monthlyRevenue')).toBeUndefined();
  });

  it('aponta volume de pedidos implausível por dia', () => {
    const problemas = checkBusinessCoherence(
      { ...negocioBase, monthlyOrders: 20000, monthlyRevenue: 1000000 },
      [produto()],
      [cliente()],
      [pedido()]
    );
    expect(problemas.some((problema) => problema.field === 'monthlyOrders')).toBe(true);
  });

  it('aponta investimento em anúncios desproporcional ao faturamento', () => {
    const problemas = checkBusinessCoherence(
      { ...negocioBase, averageTicket: 20, monthlyOrders: 600, monthlyRevenue: 12000, monthlyAdsInvestment: 2000 },
      [produto()],
      [cliente()],
      [pedido()]
    );
    const anuncio = problemas.find((problema) => problema.field === 'monthlyAdsInvestment');
    expect(anuncio).toBeDefined();
    expect(anuncio!.message).toContain('17%');
  });

  it('aponta ausência de canal e dependência de um único canal', () => {
    const semCanal = checkBusinessCoherence(
      { ...negocioBase, mainSalesChannel: '', secondarySalesChannels: [] },
      [produto()],
      [cliente()],
      [pedido()]
    );
    expect(semCanal.find((problema) => problema.field === 'mainSalesChannel')?.severity).toBe('erro');

    const umCanal = checkBusinessCoherence(
      { ...negocioBase, secondarySalesChannels: [] },
      [produto()],
      [cliente()],
      [pedido()]
    );
    const aviso = umCanal.find((problema) => problema.field === 'mainSalesChannel');
    expect(aviso?.severity).toBe('atencao');
    expect(aviso?.message).toContain('iFood');
  });

  it('aponta falta de presença digital, de cardápio, de clientes e de segmento', () => {
    const problemas = checkBusinessCoherence({ ...negocioBase, instagram: '', website: '', segment: '' }, [], [], []);
    const mensagens = problemas.map((problema) => problema.message).join(' | ');
    expect(mensagens).toContain('Sem Instagram nem site');
    expect(mensagens).toContain('Nenhum produto cadastrado');
    expect(mensagens).toContain('não há clientes');
    expect(mensagens).toContain('Segmento do negócio');
  });

  it('avisa quando há poucos pedidos para concluir padrões', () => {
    const poucos: Order[] = Array.from({ length: 5 }, (_, i) => ({ ...pedido(), id: `o${i}`, customerId: `c${i}` }));
    const problemas = checkBusinessCoherence(negocioBase, [produto()], [cliente()], poucos);
    expect(problemas.some((problema) => problema.message.includes('pedido'))).toBe(true);
  });
});
