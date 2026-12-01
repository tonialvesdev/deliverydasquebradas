import { describe, expect, it } from 'vitest';
import type { Business, StorefrontOrder, Subscription, User } from '../../src/types';
import { checkCoupon, CouponError, discounted, parsePlanCoupon } from './cuponsPlano';
import { remindersDue } from './lembretesPlano';
import { npsSummary, type NpsResponse } from './pesquisaSatisfacao';
import { customerOrderCountFor } from '../routes/storefront';

/** Cupons dos planos, lembretes de vencimento, pesquisa de satisfação e o nº de pedidos do cliente na comanda. */
const agora = new Date('2026-11-29T15:00:00.000Z'); // meio-dia em Brasília

describe('cupons dos planos', () => {
  const novo = () => 'c1';
  it('confere o cupom criado no painel', () => {
    expect(parsePlanCoupon({ code: ' bem vindo-50 ', percentOff: 50 }, novo, agora)).toMatchObject({
      code: 'BEMVINDO-50',
      percentOff: 50,
      plans: [],
      firstPaymentOnly: true,
      uses: 0,
      active: true
    });
    // Sem código, desconto acima de 90% ou validade no passado: recusa.
    expect(parsePlanCoupon({ code: 'AB', percentOff: 10 }, novo, agora)).toBeNull();
    expect(parsePlanCoupon({ code: 'TUDO', percentOff: 100 }, novo, agora)).toBeNull();
    expect(parsePlanCoupon({ code: 'VELHO', percentOff: 10, expiresOn: '2026-11-28' }, novo, agora)).toBeNull();
  });

  it('vale só dentro das regras: validade, limite, plano e primeiro pagamento', () => {
    const cupom = parsePlanCoupon(
      { code: 'CRM20', percentOff: 20, plans: ['crm'], maxUses: 2, expiresOn: '2026-12-31' },
      novo,
      agora
    )!;
    expect(checkCoupon(cupom, 'crm', false, agora).code).toBe('CRM20');
    expect(() => checkCoupon(cupom, 'crm_ai', false, agora)).toThrow('não vale para este plano');
    expect(() => checkCoupon(cupom, 'crm', true, agora)).toThrow('primeiro pagamento');
    expect(() => checkCoupon({ ...cupom, uses: 2 }, 'crm', false, agora)).toThrow(CouponError);
    expect(() => checkCoupon({ ...cupom, active: false }, 'crm', false, agora)).toThrow('não encontrado');
    expect(() => checkCoupon(cupom, 'crm', false, new Date('2027-01-02T15:00:00.000Z'))).toThrow('venceu');
    expect(discounted(16990, 20)).toBe(13592);
    expect(discounted(150, 90)).toBe(100);
  });
});

describe('lembrete de vencimento para o lojista', () => {
  const dono = (id: string, criada: string): User =>
    ({ id, name: `Ana ${id}`, email: `${id}@loja.com`, createdAt: criada, businessId: `b-${id}` }) as User;
  const lojas = [
    { id: 'b-pix', userId: 'pix', name: 'Pizzaria', ownerWhatsapp: '21999990000' },
    { id: 'b-teste', userId: 'teste', name: 'Açaí', whatsapp: '21988880000' }
  ] as Business[];
  const plano = (userId: string, ends: string, extra: Partial<Subscription> = {}): Subscription => ({
    id: userId,
    userId,
    planId: 'crm',
    status: 'active',
    currentPeriodEndsAt: ends,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...extra
  });
  const usuarios = [
    dono('pix', '2026-01-01T00:00:00.000Z'), // plano por Pix vence em 2 dias
    dono('cartao', '2026-01-01T00:00:00.000Z'), // cartão que renova sozinho: sem lembrete
    dono('teste', '2026-11-15T20:00:00.000Z'), // teste acaba hoje (14 dias)
    dono('longe', '2026-01-01T00:00:00.000Z') // vence em 10 dias
  ];
  const planos = [
    plano('pix', '2026-12-01T20:00:00.000Z'),
    plano('cartao', '2026-12-01T20:00:00.000Z', { externalReference: 'mp-cartao:1' }),
    plano('longe', '2026-12-09T20:00:00.000Z')
  ];

  it('avisa 3 dias antes e no dia; o cartão que renova sozinho fica de fora', () => {
    const lista = remindersDue(usuarios, planos, lojas, new Set(), agora, 'https://deliverydasquebradas.maispedidoai.tech');
    expect(lista.map((item) => item.userId).sort()).toEqual(['pix', 'teste']);
    const pix = lista.find((item) => item.userId === 'pix')!;
    expect(pix).toMatchObject({ phone: '5521999990000', id: 'pix:plan:2026-12-01:antes' });
    expect(pix.text).toContain('vence em 2 dias');
    expect(pix.text).toContain('https://deliverydasquebradas.maispedidoai.tech/planos?pagar=crm');
    const teste = lista.find((item) => item.userId === 'teste')!;
    expect(teste.text).toContain('teste grátis');
    expect(teste.text).toContain('acaba hoje');
  });

  it('conta sem nome não derruba os lembretes: a mensagem começa com "Olá!"', () => {
    const semNome = { ...dono('teste', '2026-11-15T20:00:00.000Z'), name: '' };
    const [lembrete] = remindersDue([semNome], [], lojas, new Set(), agora);
    expect(lembrete.text.startsWith('Olá! O teste grátis')).toBe(true);
  });

  it('o mesmo lembrete não sai duas vezes', () => {
    const enviados = new Set(['pix:plan:2026-12-01:antes', 'teste:trial:2026-11-29:hoje']);
    expect(remindersDue(usuarios, planos, lojas, enviados, agora)).toEqual([]);
  });
});

describe('pesquisa de satisfação', () => {
  const resposta = (id: string, businessId: string, score: number, createdAt: string): NpsResponse => ({
    id,
    userId: id,
    businessId,
    businessName: `Loja ${businessId}`,
    score,
    createdAt
  });
  it('vale a resposta mais recente de cada loja; NPS = indicariam menos não indicariam', () => {
    const resumo = npsSummary(
      [
        resposta('1', 'a', 3, '2026-10-01T12:00:00.000Z'),
        resposta('2', 'a', 10, '2026-11-20T12:00:00.000Z'), // a Loja a mudou de ideia
        resposta('3', 'b', 9, '2026-11-21T12:00:00.000Z'),
        resposta('4', 'c', 6, '2026-11-22T12:00:00.000Z'),
        resposta('5', 'd', 8, '2026-11-23T12:00:00.000Z'),
        resposta('6', 'e', 0, '2026-01-01T12:00:00.000Z') // há mais de 180 dias: não conta
      ],
      agora
    );
    expect(resumo).toMatchObject({ answers: 4, promoters: 2, passives: 1, detractors: 1, nps: 25 });
  });
});

describe('nº de pedidos do cliente na comanda', () => {
  const pedido = (id: string, phone: string, status: StorefrontOrder['status'] = 'finished') =>
    ({ id, businessId: 'b', customerPhone: phone, status }) as StorefrontOrder;
  it('conta os pedidos do mesmo telefone na loja, sem cancelados, contando o novo', () => {
    const pedidos = [
      pedido('1', '(21) 99999-0000'),
      pedido('2', '21 999990000'),
      pedido('3', '21999990000', 'cancelled'),
      pedido('4', '21988887777'),
      { ...pedido('5', '21999990000'), businessId: 'outra' }
    ];
    expect(customerOrderCountFor(pedidos, 'b', '(21) 9 9999-0000')).toBe(3);
    expect(customerOrderCountFor(pedidos, 'b', '21977776666')).toBe(1);
    expect(customerOrderCountFor(pedidos, 'b', '')).toBeUndefined();
  });
});
