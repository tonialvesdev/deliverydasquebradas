import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Business, Subscription, User } from '../../src/types';
import { aiCostOfMonth, parseFixedCosts, subscriptionsOverview } from './assinaturasAdmin';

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

  it('separa ativas, testes e inativas e soma a receita mensal pela tabela', () => {
    const users = [
      conta('ana', '2026-09-01T00:00:00.000Z'),
      conta('bia', '2026-09-01T00:00:00.000Z'),
      conta('caio', '2026-09-01T00:00:00.000Z'),
      conta('dani', '2026-11-25T00:00:00.000Z'), // em teste
      conta('edu', '2026-09-01T00:00:00.000Z'), // teste acabou sem assinar
      conta('fabi', '2026-09-01T00:00:00.000Z'), // venceu
      // Fora da conta: administrador, funcionário da equipe interna, funcionário de loja e a demonstração.
      conta('chefe', '2026-01-01T00:00:00.000Z', { role: 'admin' }),
      conta('suporte', '2026-01-01T00:00:00.000Z', { staffRole: 'attendant' }),
      conta('caixa', '2026-01-01T00:00:00.000Z', { teamRole: 'attendant' }),
      conta('demo', '2026-11-27T00:00:00.000Z', { email: 'demo@maispedido.ai' })
    ];
    const subscriptions = [
      plano('ana', 'essential', { externalReference: 'mp-cartao:1' }),
      plano('ana', 'meta_pixel'),
      plano('bia', 'crm'),
      plano('bia', 'traffic_management'),
      plano('caio', 'crm_ai', { externalReference: 'mp-cartao:2', renewalCancelled: true }),
      plano('fabi', 'crm', { currentPeriodEndsAt: '2026-11-10T00:00:00.000Z' }),
      // O Essencial antigo da Bia (trocou pelo CRM) conta em "já assinaram".
      plano('bia', 'essential', { status: 'cancelled', updatedAt: '2026-10-01T00:00:00.000Z' }),
      plano('chefe', 'crm_ai')
    ];
    const businesses = [{ id: 'b-ana', userId: 'ana', name: 'Pizzaria da Ana' }] as Business[];
    const resumo = subscriptionsOverview(users, subscriptions, businesses, {
      now: agora,
      ignoreEmails: ['demo@maispedido.ai']
    });

    expect(resumo.counts).toEqual({ active: 3, trial: 1, inactive: 2 });
    const porId = Object.fromEntries(resumo.accounts.map((item) => [item.id, item]));
    expect(Object.keys(porId).sort()).toEqual(['ana', 'bia', 'caio', 'dani', 'edu', 'fabi']);
    expect(porId.ana).toMatchObject({
      situation: 'active',
      planId: 'essential',
      pixel: true,
      monthlyBrl: 129.9,
      billing: 'card',
      businessName: 'Pizzaria da Ana'
    });
    expect(porId.bia).toMatchObject({ planId: 'crm', traffic: true, monthlyBrl: 919.9, billing: 'manual' });
    expect(porId.caio).toMatchObject({ planId: 'crm_ai', billing: 'card_cancelled', monthlyBrl: 299.9 });
    expect(porId.dani).toMatchObject({ situation: 'trial', trialEndsAt: '2026-12-09T00:00:00.000Z', monthlyBrl: 0 });
    expect(porId.edu).toMatchObject({ situation: 'inactive', reason: 'trial_ended', planId: null });
    expect(porId.fabi).toMatchObject({ situation: 'inactive', reason: 'expired', planId: 'crm' });

    const categorias = Object.fromEntries(resumo.categories.map((item) => [item.id, item]));
    expect(categorias.essential).toMatchObject({ active: 1, ever: 2, revenueBrl: 99.9 });
    expect(categorias.crm).toMatchObject({ active: 1, ever: 2, revenueBrl: 169.9 });
    expect(categorias.crm_ai).toMatchObject({ active: 1, ever: 1, revenueBrl: 299.9 });
    expect(categorias.meta_pixel).toMatchObject({ active: 1, revenueBrl: 30 });
    expect(categorias.traffic_management).toMatchObject({ active: 1, revenueBrl: 750 });
    expect(resumo.revenueBrl).toBe(1349.7);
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
});
