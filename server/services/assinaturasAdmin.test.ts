import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Business, Subscription, User } from '../../src/types';
import {
  aiCostOfMonth,
  externalPayments,
  funnelOf,
  parseExternalIncome,
  parseFixedCosts,
  receivedPayments,
  revenueOfMonth,
  subscriptionsOverview,
  type ReceivedPayment
} from './assinaturasAdmin';

const agora = new Date('2026-11-28T12:00:00.000Z');
const conta = (id: string, criada: string, extra: Partial<User> = {}): User => ({
  id,
  name: `Dono ${id}`,
  email: `${id}@loja.com`,
  businessId: `b-${id}`,
  createdAt: criada,
  ...extra
});
const plano = (userId: string, planId: Subscription['planId'], extra: Partial<Subscription> = {}): Subscription => ({
  id: `${userId}-${planId}`,
  userId,
  planId,
  status: 'active',
  currentPeriodEndsAt: '2026-12-20T00:00:00.000Z',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-11-20T00:00:00.000Z',
  ...extra
});

describe('painel de assinaturas', () => {
  // O plano ativo é conferido contra o relógio: fixo no dia do teste.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(agora);
  });
  afterEach(() => vi.useRealTimers());

  it('separa pagas, ativadas à mão, testes e inativas; a receita é só o que entrou pelo sistema no mês', () => {
    const users = [
      conta('ana', '2026-09-01T00:00:00.000Z'),
      conta('bia', '2026-09-01T00:00:00.000Z'),
      conta('caio', '2026-09-01T00:00:00.000Z'),
      conta('dani', '2026-11-25T00:00:00.000Z'), // em teste
      conta('edu', '2026-09-01T00:00:00.000Z'), // teste acabou sem assinar
      conta('fabi', '2026-09-01T00:00:00.000Z'), // venceu
      conta('gabi', '2026-09-01T00:00:00.000Z'), // plano ligado à mão no painel, sem pagamento
      // Fora da conta: administrador, funcionário da equipe interna, funcionário de loja e a demonstração.
      conta('chefe', '2026-01-01T00:00:00.000Z', { role: 'admin' }),
      conta('suporte', '2026-01-01T00:00:00.000Z', { staffRole: 'attendant' }),
      conta('caixa', '2026-01-01T00:00:00.000Z', { teamRole: 'attendant' }),
      conta('demo', '2026-11-27T00:00:00.000Z', { email: 'demo@deliverydq.ai' })
    ];
    const subscriptions = [
      plano('ana', 'essential', { externalReference: 'mp-cartao:1' }),
      plano('ana', 'meta_pixel'),
      plano('bia', 'crm'),
      plano('bia', 'traffic_management'),
      plano('caio', 'crm_ai', { externalReference: 'mp-cartao:2', renewalCancelled: true }),
      plano('fabi', 'crm', { currentPeriodEndsAt: '2026-11-10T00:00:00.000Z' }),
      plano('gabi', 'crm'),
      // O Essencial antigo da Bia (trocou pelo CRM) conta em "já assinaram".
      plano('bia', 'essential', { status: 'cancelled', updatedAt: '2026-10-01T00:00:00.000Z' }),
      plano('chefe', 'crm_ai')
    ];
    const businesses = [
      {
        id: 'b-ana',
        userId: 'ana',
        name: 'Pizzaria da Ana',
        whatsapp: '(21) 3333-4444',
        ownerWhatsapp: '21 99888-7766'
      }
    ] as Business[];
    const pago = (
      userId: string,
      valor: number,
      quando: string,
      partes: ReceivedPayment['parts']
    ): ReceivedPayment => ({
      id: `${userId}-${quando}`,
      userId,
      method: 'pix',
      paidAt: quando,
      totalBrl: valor,
      parts: partes,
      periodEndsAt: '2026-12-20T00:00:00.000Z'
    });
    const payments = [
      pago('ana', 129.9, '2026-11-05T15:00:00.000Z', [
        { id: 'essential', brl: 99.9 },
        { id: 'meta_pixel', brl: 30 }
      ]),
      pago('bia', 169.9, '2026-11-10T15:00:00.000Z', [{ id: 'crm', brl: 169.9 }]),
      // Pago em outubro: a conta está paga, mas o dinheiro não é deste mês.
      pago('caio', 299.9, '2026-10-29T15:00:00.000Z', [{ id: 'crm_ai', brl: 299.9 }])
    ];
    const resumo = subscriptionsOverview(users, subscriptions, businesses, {
      now: agora,
      ignoreEmails: ['demo@deliverydq.ai'],
      payments,
      lastOrders: { 'b-ana': '2026-11-27T20:00:00.000Z' }
    });

    expect(resumo.counts).toEqual({ active: 3, manual: 1, trial: 1, inactive: 2 });
    const porId = Object.fromEntries(resumo.accounts.map((item) => [item.id, item]));
    expect(Object.keys(porId).sort()).toEqual(['ana', 'bia', 'caio', 'dani', 'edu', 'fabi', 'gabi']);
    expect(porId.gabi).toMatchObject({ situation: 'manual', planId: 'crm', monthlyBrl: 0 });
    expect(porId.ana).toMatchObject({
      situation: 'active',
      planId: 'essential',
      pixel: true,
      monthlyBrl: 129.9,
      billing: 'card',
      businessName: 'Pizzaria da Ana',
      // O WhatsApp do responsável vale antes do da loja.
      phone: '5521998887766',
      lastOrderAt: '2026-11-27T20:00:00.000Z'
    });
    expect(porId.bia).toMatchObject({ planId: 'crm', traffic: true, monthlyBrl: 919.9, billing: 'manual' });
    expect(porId.caio).toMatchObject({ planId: 'crm_ai', billing: 'card_cancelled', monthlyBrl: 299.9 });
    expect(porId.dani).toMatchObject({ situation: 'trial', trialEndsAt: '2026-12-09T00:00:00.000Z', monthlyBrl: 0 });
    expect(porId.edu).toMatchObject({ situation: 'inactive', reason: 'trial_ended', planId: null });
    expect(porId.fabi).toMatchObject({ situation: 'inactive', reason: 'expired', planId: 'crm' });

    const categorias = Object.fromEntries(resumo.categories.map((item) => [item.id, item]));
    expect(categorias.essential).toMatchObject({ active: 1, ever: 2, revenueBrl: 99.9 });
    // O CRM da Gabi foi ligado à mão: não conta como ativa paga.
    expect(categorias.crm).toMatchObject({ active: 1, ever: 3, revenueBrl: 169.9 });
    expect(categorias.crm_ai).toMatchObject({ active: 1, ever: 1, revenueBrl: 0 });
    expect(categorias.meta_pixel).toMatchObject({ active: 1, revenueBrl: 30 });
    expect(categorias.traffic_management).toMatchObject({ active: 1, revenueBrl: 0 });
    expect(resumo.revenueBrl).toBe(299.8);
  });

  it('junta os Pix pagos e as cobranças do cartão, dividindo o Essencial com o Pixel', () => {
    const lista = receivedPayments(
      [
        {
          id: 'c1',
          userId: 'ana',
          planId: 'essential',
          withPixel: true,
          amountCents: 12990,
          status: 'paid',
          paidAt: '2026-11-05T15:00:00.000Z',
          periodEndsAt: '2026-12-05T15:00:00.000Z'
        },
        { id: 'c2', userId: 'ana', planId: 'crm', amountCents: 16990, status: 'expired' }
      ] as never[],
      [
        {
          id: 'k1',
          userId: 'bia',
          planId: 'crm_ai',
          amountCents: 29990,
          appliedPayments: ['p1', 'p2'],
          received: [{ id: 'p2', amountCents: 29990, paidAt: '2026-11-20T15:00:00.000Z' }],
          lastPaymentAt: '2026-10-20T15:00:00.000Z',
          periodEndsAt: '2026-12-20T15:00:00.000Z'
        }
      ] as never[]
    );
    expect(lista).toEqual([
      expect.objectContaining({
        method: 'pix',
        totalBrl: 129.9,
        parts: [
          { id: 'essential', brl: 99.9 },
          { id: 'meta_pixel', brl: 30 }
        ]
      }),
      expect.objectContaining({ method: 'card', paidAt: '2026-11-20T15:00:00.000Z', totalBrl: 299.9 }),
      // Cobrança antiga, de antes de a data ser guardada: vale a do último pagamento.
      expect.objectContaining({ method: 'card', paidAt: '2026-10-20T15:00:00.000Z', totalBrl: 299.9 })
    ]);
  });

  it('projeta o custo de IA do mês no ritmo de até hoje', () => {
    const uso = [
      { periodStart: '2026-11-01T00:00:00.000Z', costMicros: 2_000_000 },
      { periodStart: '2026-11-01T00:00:00.000Z', costMicros: 1_000_000 },
      { periodStart: '2026-10-01T00:00:00.000Z', costMicros: 9_000_000 }
    ] as never[];
    // US$ 3 até a meia-noite do dia 16 em Brasília (metade do mês de 30 dias): R$ 15 até agora, R$ 30 no mês.
    const metade = aiCostOfMonth(uso, '2026-11-01T00:00:00.000Z', 5, new Date('2026-11-16T03:00:00.000Z'));
    expect(metade).toEqual({ soFarBrl: 15, projectedBrl: 30 });
    // No primeiro dia (1h da manhã em Brasília), conta pelo menos um dia inteiro (a projeção não explode).
    const inicio = aiCostOfMonth(uso, '2026-11-01T00:00:00.000Z', 5, new Date('2026-11-01T04:00:00.000Z'));
    expect(inicio.projectedBrl).toBe(450);
  });

  it('confere os custos fixos enviados pelo painel', () => {
    const novo = () => 'id-novo';
    expect(parseFixedCosts([{ name: ' Servidor ', monthlyBrl: '89.9' }], novo)).toEqual([
      { id: 'id-novo', name: 'Servidor', monthlyBrl: 89.9 }
    ]);
    expect(parseFixedCosts([{ name: '', monthlyBrl: 10 }], novo)).toBeNull();
    expect(parseFixedCosts([{ name: 'X', monthlyBrl: -1 }], novo)).toBeNull();
    expect(parseFixedCosts('nada', novo)).toBeNull();
  });

  it('recebimento fora do sistema: confere o que chega e entra na receita do mês em que chegou', () => {
    const novo = () => 'f1';
    const item = parseExternalIncome(
      { description: ' Tráfego da Bella ', category: 'traffic_management', amountBrl: '750', receivedOn: '2026-11-27' },
      novo,
      agora
    );
    expect(item).toMatchObject({ id: 'f1', description: 'Tráfego da Bella', amountBrl: 750, receivedOn: '2026-11-27' });
    // Sem descrição, categoria que não existe, valor zero ou dia no futuro: recusa.
    const base = { description: 'X', category: 'crm', amountBrl: 10, receivedOn: '2026-11-27' };
    expect(parseExternalIncome({ ...base, description: '' }, novo, agora)).toBeNull();
    expect(parseExternalIncome({ ...base, category: 'outra' }, novo, agora)).toBeNull();
    expect(parseExternalIncome({ ...base, amountBrl: 0 }, novo, agora)).toBeNull();
    expect(parseExternalIncome({ ...base, receivedOn: '2026-11-29' }, novo, agora)).toBeNull();
    const receita = revenueOfMonth(externalPayments([item!]), '2026-11');
    expect(receita.totalBrl).toBe(750);
    expect(receita.byCategory.get('traffic_management')).toBe(750);
    expect(revenueOfMonth(externalPayments([item!]), '2026-10').totalBrl).toBe(0);
  });

  it('conversão do mês: contas novas, testes que pagaram, primeiros pagamentos e quem parou de pagar', () => {
    const donos = [
      conta('nova', '2026-11-20T12:00:00.000Z'), // conta nova, ainda em teste
      conta('virou', '2026-11-01T12:00:00.000Z'), // teste acabou dia 15 e pagou
      conta('saiu', '2026-11-02T12:00:00.000Z'), // teste acabou dia 16 sem pagar
      conta('perdida', '2026-08-01T12:00:00.000Z') // pagou em outubro e o plano acabou dia 20/11
    ];
    const pagamento = (userId: string, paidAt: string, periodEndsAt: string): ReceivedPayment => ({
      id: userId,
      userId,
      method: 'pix',
      paidAt,
      totalBrl: 99.9,
      parts: [{ id: 'essential', brl: 99.9 }],
      periodEndsAt
    });
    const novembro = funnelOf(
      '2026-11',
      donos,
      [
        pagamento('virou', '2026-11-15T15:00:00.000Z', '2026-12-15T15:00:00.000Z'),
        pagamento('perdida', '2026-10-20T15:00:00.000Z', '2026-11-20T15:00:00.000Z')
      ],
      agora
    );
    expect(novembro).toEqual({
      month: '2026-11',
      newAccounts: 3,
      trialsEnded: 2,
      trialsConverted: 1,
      firstPayments: 1,
      lost: 1
    });
  });
});
