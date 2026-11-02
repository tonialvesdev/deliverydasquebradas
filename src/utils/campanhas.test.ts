import { describe, expect, it } from 'vitest';
import type { CrmCustomer, StorefrontOrder } from '../types';
import { campaignResults, renderCampaignMessage, selectRecipients } from './campanhas';

const cliente = (id: string, stage: CrmCustomer['stage'], parcial: Partial<CrmCustomer> = {}) =>
  ({
    id,
    name: `Cliente ${id}`,
    phone: `(11) 9${id.padStart(4, '0')}-0000`,
    stage,
    tags: [],
    totalOrders: 1,
    totalSpent: 10,
    averageTicket: 10,
    firstOrderAt: '',
    lastOrderAt: '',
    daysSinceLast: 40,
    notes: '',
    ...parcial
  }) as CrmCustomer;

describe('campanhas', () => {
  it('monta a mensagem com nome, loja, cupom e link', () => {
    const modelo = 'Oi, {nome}! Aqui é da {loja}. Use o cupom {cupom} no próximo pedido: {cardapio}';
    expect(
      renderCampaignMessage(modelo, {
        name: 'Maria Souza',
        business: 'Burger X',
        coupon: 'VOLTA10',
        menuUrl: 'https://x/pedido/b'
      })
    ).toBe('Oi, Maria! Aqui é da Burger X. Use o cupom VOLTA10 no próximo pedido: https://x/pedido/b');
    expect(renderCampaignMessage(modelo + ' Até logo!', { name: 'Maria', business: 'Burger X' })).toBe(
      'Oi, Maria! Aqui é da Burger X. Até logo!'
    );
    expect(renderCampaignMessage(modelo, { name: 'Maria', business: 'Burger X', menuUrl: 'https://x/pedido/b' })).toBe(
      'Oi, Maria! Aqui é da Burger X. https://x/pedido/b'
    );
  });

  it('seleciona o segmento sem repetidos, sem telefone e sem quem pediu para sair', () => {
    const lista = [
      cliente('1', 'at_risk'),
      cliente('2', 'inactive', { tags: ['VIP'] }),
      cliente('3', 'recurring', { tags: ['vip'] }),
      cliente('4', 'at_risk', { tags: ['Sem campanhas'] }),
      cliente('5', 'at_risk', { phone: '123' }),
      cliente('6', 'at_risk', { phone: '(11) 90001-0000' }) // mesmo telefone do 1
    ];
    expect(selectRecipients(lista, { stages: ['at_risk', 'inactive'] }).map((c) => c.id)).toEqual(['1', '2']);
    expect(selectRecipients(lista, { stages: [], tag: 'VIP' }).map((c) => c.id)).toEqual(['2', '3']);
  });

  it('conta quem voltou a pedir depois do envio', () => {
    const pedido = (phone: string, createdAt: string, total: number, parcial: Partial<StorefrontOrder> = {}) =>
      ({ customerPhone: phone, createdAt, total, status: 'finished', ...parcial }) as StorefrontOrder;
    const resultado = campaignResults(
      {
        recipients: [
          { customerId: 'a', name: 'A', phone: '11911110000', sentAt: '2026-10-01T12:00:00.000Z' },
          { customerId: 'b', name: 'B', phone: '11922220000', sentAt: '2026-10-01T12:00:00.000Z' },
          { customerId: 'c', name: 'C', phone: '11933330000' }
        ]
      },
      [
        pedido('(11) 91111-0000', '2026-10-03T12:00:00.000Z', 50),
        pedido('(11) 91111-0000', '2026-10-05T12:00:00.000Z', 30),
        pedido('(11) 92222-0000', '2026-09-30T12:00:00.000Z', 99), // antes do envio
        pedido('(11) 92222-0000', '2026-10-30T12:00:00.000Z', 99), // depois de 15 dias
        pedido('(11) 92222-0000', '2026-10-02T12:00:00.000Z', 99, { status: 'cancelled' }),
        pedido('(11) 93333-0000', '2026-10-02T12:00:00.000Z', 99) // não recebeu
      ]
    );
    expect(resultado).toEqual({ sent: 2, ordered: 1, revenue: 80 });
  });
});
