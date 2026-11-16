import { describe, expect, it } from 'vitest';
import type { StorefrontOrder, WhatsAppMessage } from '../types';
import { anonymize, complaintEvidence } from './reclamacoes';

const agora = Date.parse('2026-11-15T23:00:00Z');
const pedido = (parcial: Partial<StorefrontOrder>) =>
  ({
    id: 'o',
    customerName: 'Carla Menezes',
    fulfillment: 'delivery',
    items: [{ name: 'Pizza Calabresa', quantity: 1 }],
    status: 'finished',
    createdAt: '2026-11-13T23:30:00Z', // sexta, 20h em São Paulo
    ...parcial
  }) as StorefrontOrder;

describe('material das reclamações', () => {
  it('tira e-mail, CPF, telefone e o nome do cliente', () => {
    expect(
      anonymize('Sou a Carla, cpf 123.456.789-09, fone (21) 98888-7777, email carla@x.com', ['Carla Menezes'])
    ).toBe('Sou a [cliente], cpf [cpf], fone [telefone], email [e-mail]');
  });

  it('junta notas baixas (com quando e o quê), cancelamentos por motivo e conversas passadas para a equipe', () => {
    const mensagens = [
      {
        id: 'm1',
        direction: 'incoming',
        from: '5521988887777',
        contactName: 'Carlinha',
        text: 'Carlinha aqui, o pedido atrasou 1 hora!',
        createdAt: '2026-11-14T22:00:00Z'
      },
      {
        id: 'm2',
        direction: 'outgoing',
        to: '5521988887777',
        bot: true,
        handoff: true,
        text: 'Vou chamar alguém',
        createdAt: '2026-11-14T22:00:05Z'
      }
    ] as unknown as WhatsAppMessage[];
    const material = complaintEvidence({
      orders: [
        pedido({ review: { rating: 2, comment: 'Veio fria. Carla.', createdAt: '2026-11-13T23:50:00Z' } }),
        pedido({ review: { rating: 5, createdAt: '2026-11-13T23:50:00Z' } }),
        pedido({ status: 'cancelled', cancelReason: 'store_busy' }),
        pedido({ status: 'cancelled', createdAt: '2026-09-01T12:00:00Z' }) // fora do período
      ],
      messages: mensagens,
      days: 30,
      now: agora
    });
    expect(material.counts).toEqual({ reviews: 2, badReviews: 1, cancelled: 1, handoffs: 1, orders: 3 });
    const texto = material.lines.join('\n');
    expect(texto).toContain('nota 2 · sexta 20h · entrega · Pizza Calabresa · "Veio fria. [cliente]."');
    expect(texto).toContain('Cancelamentos (1 de 3 pedidos)');
    expect(texto).toContain('[cliente] aqui, o pedido atrasou 1 hora!');
    expect(texto).not.toMatch(/Carla|Carlinha|98888/);
  });

  it('sem nada no período, não há material', () => {
    expect(complaintEvidence({ orders: [pedido({})], messages: [], days: 7, now: agora }).lines).toEqual([]);
  });
});
