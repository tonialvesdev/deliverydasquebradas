import { describe, expect, it } from 'vitest';
import type { AbandonedCheckout, StorefrontOrder } from '../types';
import {
  automationCandidates,
  dailySummary,
  defaultAutomations,
  insideSendingHours,
  isOptOutMessage,
  renderAutomation,
  sanitizeAutomations
} from './automacoes';

// Segunda, 9 de novembro de 2026, 15h em São Paulo.
const agora = new Date('2026-11-09T15:00:00-03:00');
const atras = (horas: number) => new Date(agora.getTime() - horas * 3_600_000).toISOString();
const dias = (n: number) => atras(n * 24);
const config = (kind: keyof ReturnType<typeof defaultAutomations>['kinds']) => defaultAutomations().kinds[kind];

let n = 0;
const pedido = (parcial: Partial<StorefrontOrder>): StorefrontOrder =>
  ({
    id: `o${++n}`,
    publicToken: `t${n}`,
    businessId: 'b',
    orderNumber: 2000 + n,
    customerName: 'Ana Souza',
    customerPhone: '21988887777',
    fulfillment: 'pickup',
    items: [{ productId: 'p', name: 'Pizza', quantity: 1, unitPrice: 40, total: 40 }],
    subtotal: 40,
    deliveryFee: 0,
    total: 40,
    payment: 'pix',
    status: 'finished',
    createdAt: dias(1),
    updatedAt: dias(1),
    ...parcial
  }) as StorefrontOrder;

const checkout = (parcial: Partial<AbandonedCheckout>): AbandonedCheckout => ({
  id: 'c1',
  businessId: 'b',
  checkoutId: 'navegador-1',
  customerName: 'Bruno Lima',
  customerPhone: '21977776666',
  items: [{ productId: 'p', name: 'Pizza', quantity: 1, unitPrice: 40 }],
  subtotal: 40,
  fulfillment: 'delivery',
  status: 'open',
  createdAt: atras(2),
  updatedAt: atras(2),
  ...parcial
});

const dados = (orders: StorefrontOrder[], checkouts: AbandonedCheckout[] = []) => ({
  orders,
  checkouts,
  storeName: 'Pizzaria Bella'
});

describe('configuração das automações', () => {
  it('tudo começa desligado e o que vem errado não muda nada', () => {
    const padrao = defaultAutomations();
    expect(Object.values(padrao.kinds).every((item) => !item.enabled)).toBe(true);
    const salvo = sanitizeAutomations(
      {
        sendFrom: '25:00',
        weeklyLimit: 99,
        ownerEmail: 'não é email',
        kinds: {
          reactivation: {
            enabled: true,
            couponPercent: 80,
            days: 0,
            templateName: 'Volte Já',
            templateParams: ['cliente', 'xpto']
          }
        }
      },
      padrao
    );
    expect(salvo.sendFrom).toBe('09:00');
    expect(salvo.weeklyLimit).toBe(7);
    expect(salvo.ownerEmail).toBe('');
    expect(salvo.kinds.reactivation).toMatchObject({ enabled: true, couponPercent: 50, days: 1, templateName: '' });
    expect(salvo.kinds.reactivation.templateParams).toEqual(['cliente']);
    expect(salvo.kinds.abandoned_cart).toEqual(padrao.kinds.abandoned_cart);
  });

  it('monta o texto e respeita o horário de envio', () => {
    expect(renderAutomation('Oi, {cliente}! Cupom {cupom} .', { cliente: 'Ana' })).toBe('Oi, Ana! Cupom.');
    const horario = { sendFrom: '09:00', sendUntil: '21:00' };
    expect(insideSendingHours(horario, agora)).toBe(true);
    expect(insideSendingHours(horario, new Date('2026-11-09T22:30:00-03:00'))).toBe(false);
    expect(insideSendingHours({ sendFrom: '18:00', sendUntil: '02:00' }, new Date('2026-11-09T01:00:00-03:00'))).toBe(
      true
    );
    expect(isOptOutMessage('SAIR')).toBe(true);
    expect(isOptOutMessage(' parar! ')).toBe(true);
    expect(isOptOutMessage('quero sair mais cedo hoje')).toBe(false);
  });
});

describe('quem recebe cada automação', () => {
  it('carrinho abandonado: depois da espera, até um dia, e não se o cliente já pediu', () => {
    const cedo = checkout({ id: 'c2', updatedAt: atras(0.25) });
    const velho = checkout({ id: 'c3', updatedAt: dias(2) });
    const pediu = checkout({ id: 'c4', customerPhone: '21988887777' });
    const lista = automationCandidates(
      'abandoned_cart',
      config('abandoned_cart'),
      dados([pedido({ createdAt: atras(1) })], [checkout({}), cedo, velho, pediu]),
      agora
    );
    expect(lista.map((item) => item.key)).toEqual(['abandoned_cart:c1:2026-11-09']);
    expect(lista[0]).toMatchObject({ checkoutId: 'navegador-1', values: { cliente: 'Bruno', loja: 'Pizzaria Bella' } });
  });

  it('cliente sumido: entre 30 e 60 dias sem pedir; cancelado não conta como pedido', () => {
    const lista = automationCandidates(
      'reactivation',
      config('reactivation'),
      dados([
        pedido({ customerPhone: '21911111111', createdAt: dias(35) }),
        pedido({ customerPhone: '21911111111', createdAt: dias(2), status: 'cancelled' }),
        pedido({ customerPhone: '21922222222', createdAt: dias(10) }),
        pedido({ customerPhone: '21933333333', createdAt: dias(90) })
      ]),
      agora
    );
    expect(lista.map((item) => item.phone)).toEqual(['21911111111']);
  });

  it('segundo pedido: só quem tem exatamente um pedido, entre 7 e 14 dias atrás', () => {
    const lista = automationCandidates(
      'second_order',
      config('second_order'),
      dados([
        pedido({ customerPhone: '21911111111', createdAt: dias(8) }),
        pedido({ customerPhone: '21922222222', createdAt: dias(8) }),
        pedido({ customerPhone: '21922222222', createdAt: dias(3) }),
        pedido({ customerPhone: '21933333333', createdAt: dias(3) }),
        pedido({ customerPhone: '21944444444', createdAt: dias(8), source: 'ifood' })
      ]),
      agora
    );
    expect(lista.map((item) => item.phone)).toEqual(['21911111111']);
  });

  it('avaliação: pedido concluído há mais que a espera, sem avaliação, fora do iFood', () => {
    const lista = automationCandidates(
      'review_request',
      config('review_request'),
      dados([
        pedido({ id: 'ok', updatedAt: atras(2) }),
        pedido({ id: 'cedo', updatedAt: atras(0.5) }),
        pedido({ id: 'ontem', updatedAt: atras(20) }),
        pedido({ id: 'avaliado', updatedAt: atras(2), review: { rating: 5, createdAt: atras(1) } }),
        pedido({ id: 'ifood', updatedAt: atras(2), source: 'ifood' }),
        pedido({ id: 'preparo', updatedAt: atras(2), status: 'preparing' })
      ]),
      agora
    );
    expect(lista.map((item) => item.key)).toEqual(['review_request:ok']);
    expect(lista[0].orderToken).toBe(`t${n - 5}`);
  });

  it('cashback vencendo: saldo que vence nos próximos dias', () => {
    const ganhou = pedido({
      cashbackEarned: 6,
      cashbackEarnedAt: dias(58),
      cashbackExpiresAt: new Date(agora.getTime() + 2 * 86_400_000).toISOString(),
      createdAt: dias(58)
    });
    const longe = pedido({
      customerPhone: '21955555555',
      cashbackEarned: 6,
      cashbackEarnedAt: dias(5),
      cashbackExpiresAt: new Date(agora.getTime() + 50 * 86_400_000).toISOString(),
      createdAt: dias(5)
    });
    const lista = automationCandidates('cashback_expiring', config('cashback_expiring'), dados([ganhou, longe]), agora);
    expect(lista).toHaveLength(1);
    expect(lista[0].values).toMatchObject({ saldo: 'R$ 6,00', vencimento: '11/11' });
  });

  it('resumo do dia: pedidos, faturamento, cancelados e o mais vendido', () => {
    const hoje = '2026-11-09';
    const resumo = dailySummary(
      [
        pedido({
          createdAt: atras(3),
          total: 50,
          items: [{ productId: 'a', name: 'Calabresa', quantity: 2, unitPrice: 25, total: 50 }]
        }),
        pedido({
          createdAt: atras(2),
          total: 30,
          items: [{ productId: 'b', name: 'Suco', quantity: 1, unitPrice: 30, total: 30 }]
        }),
        pedido({ createdAt: atras(1), status: 'cancelled' }),
        pedido({ createdAt: dias(3) })
      ],
      hoje
    );
    expect(resumo).toMatchObject({ orders: 2, revenue: 80, cancelled: 1 });
    expect(resumo.text).toContain('mais vendido: Calabresa (2)');
  });

  it('resumo do dia: compara com a semana passada, destaca nota ruim, estoque baixo e prevê amanhã', () => {
    const hoje = '2026-11-09'; // segunda
    const em = (dia: string, hora = '15:00') => new Date(`${dia}T${hora}:00-03:00`).toISOString();
    const lista = [
      pedido({ createdAt: em(hoje), total: 120 }),
      pedido({
        createdAt: em(hoje),
        total: 30,
        review: { rating: 2, comment: 'frio', createdAt: em(hoje, '20:00') }
      } as never),
      pedido({ createdAt: em('2026-11-02'), total: 100 }), // segunda passada
      // Terças das últimas semanas: 3, 1, 2 pedidos (a mais antiga é antes do primeiro pedido e não conta).
      ...[1, 2, 3].map(() => pedido({ createdAt: em('2026-11-03') })),
      pedido({ createdAt: em('2026-10-27') }),
      ...[1, 2].map(() => pedido({ createdAt: em('2026-10-20') }))
    ];
    const resumo = dailySummary(lista, hoje, { lowStock: ['Mussarela', 'Calabresa', 'Massa', 'Tomate'] });
    expect(resumo.change).toBe(50);
    expect(resumo.text).toContain('+50% sobre segunda passado');
    expect(resumo.text).toContain('1 ruim(ns): vale ligar para o cliente');
    expect(resumo.text).toContain('estoque baixo: Mussarela, Calabresa, Massa e outros');
    expect(resumo.expectedTomorrow).toBe(2);
    expect(resumo.text).toContain('amanhã (terça) costuma ter uns 2 pedidos');
    expect(resumo.text).not.toContain('\n');
  });

  it('resumo do dia sem histórico: nada de comparação nem previsão inventada', () => {
    const resumo = dailySummary([pedido({ createdAt: new Date('2026-11-09T18:00:00Z').toISOString() })], '2026-11-09');
    expect(resumo.change).toBeNull();
    expect(resumo.expectedTomorrow).toBe(0);
    expect(resumo.text).not.toContain('amanhã');
  });
});

describe('cashback em pausa', () => {
  it('o aviso de cashback vencendo fica fora das automações que rodam', async () => {
    const { ACTIVE_AUTOMATIONS } = await import('./automacoes');
    expect(ACTIVE_AUTOMATIONS.some((item) => item.id === 'cashback_expiring')).toBe(false);
  });
});
