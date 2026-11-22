import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../src/types';
import { nextTicketNumber, startOfSaoPauloDay, ticketPeriodStart } from './numeroComanda';

const pedido = (createdAt: string, ticketNumber?: number, businessId = 'b') =>
  ({ businessId, createdAt, ticketNumber }) as StorefrontOrder;

describe('número da comanda', () => {
  it('contínuo (padrão): não cria número próprio', () => {
    expect(ticketPeriodStart(undefined, undefined)).toBeNull();
    expect(ticketPeriodStart({ ticketNumbering: 'continuous' }, undefined)).toBeNull();
    expect(nextTicketNumber([pedido('2026-11-22T12:00:00.000Z', 5)], 'b', null)).toBeUndefined();
  });

  it('recomeça todo dia: conta desde que o caixa abriu', () => {
    const abertura = '2026-11-22T13:00:00.000Z';
    const desde = ticketPeriodStart({ ticketNumbering: 'daily' }, { openedAt: abertura });
    expect(desde).toBe(abertura);
    const pedidos = [
      pedido('2026-11-22T12:59:00.000Z', 40), // antes de abrir o caixa: outro período
      pedido('2026-11-22T13:10:00.000Z', 1),
      pedido('2026-11-22T13:20:00.000Z', 2),
      pedido('2026-11-22T13:30:00.000Z', 9, 'outra-loja')
    ];
    expect(nextTicketNumber(pedidos, 'b', desde)).toBe(3);
  });

  it('caixa aberto passando da meia-noite: a numeração continua até fechar', () => {
    const desde = ticketPeriodStart({ ticketNumbering: 'daily' }, { openedAt: '2026-11-22T21:00:00.000Z' });
    const pedidos = [pedido('2026-11-22T23:00:00.000Z', 30), pedido('2026-11-23T03:30:00.000Z', 31)];
    expect(nextTicketNumber(pedidos, 'b', desde)).toBe(32);
  });

  it('sem caixa aberto: recomeça à meia-noite de São Paulo', () => {
    const agora = new Date('2026-11-23T02:30:00.000Z'); // 23h30 do dia 22 em São Paulo
    expect(startOfSaoPauloDay(agora)).toBe('2026-11-22T03:00:00.000Z');
    const desde = ticketPeriodStart({ ticketNumbering: 'daily' }, undefined, new Date('2026-11-23T10:00:00.000Z'));
    expect(nextTicketNumber([pedido('2026-11-23T02:00:00.000Z', 12)], 'b', desde)).toBe(1);
  });
});
