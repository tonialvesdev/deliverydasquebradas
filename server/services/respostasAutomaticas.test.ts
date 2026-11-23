import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../src/types';
import { orderSituation } from './respostasAutomaticas';

const agora = Date.parse('2026-11-23T20:00:00Z');
const pedido = {
  id: 'p1',
  businessId: 'b',
  orderNumber: 57,
  ticketNumber: 12,
  publicToken: 'tokensecreto',
  customerName: 'Maria Souza',
  customerPhone: '5511987654321',
  fulfillment: 'delivery',
  address: { street: 'Rua das Flores', number: '120', neighborhood: 'Centro' },
  items: [{ productId: 'x', name: 'Pizza', quantity: 1, unitPrice: 50, total: 50 }],
  payment: 'pix',
  total: 50,
  status: 'preparing',
  createdAt: '2026-11-23T19:30:00Z'
} as unknown as StorefrontOrder;

describe('robô: "cadê meu pedido" e "Quero acompanhar meu pedido #N"', () => {
  it('o próprio cliente recebe o resumo e o link', () => {
    const resposta = orderSituation(
      [pedido],
      '5511987654321',
      'https://loja.com',
      agora,
      'Quero acompanhar meu pedido #12'
    );
    expect(resposta).toContain('Pedido #12');
    expect(resposta).toContain('Rua das Flores');
    expect(resposta).toContain('https://loja.com/pedido/status/tokensecreto');
  });

  it('outro número que cita o pedido não recebe link nem dados do cliente', () => {
    const resposta = orderSituation([pedido], '5521911112222', 'https://loja.com', agora, 'pedido #12');
    expect(resposta).not.toContain('tokensecreto');
    expect(resposta).not.toContain('Maria');
    expect(resposta).not.toContain('Rua das Flores');
    expect(resposta).toContain('não foi feito por este número');
  });
});
