import { describe, expect, it } from 'vitest';
import type { Order } from '../types';
import { getSalesPeriodSummary } from '../../server/services/salesPeriod';
import { isCompletedOrderStatus, saoPauloDay } from './orderStatus';

const pedido = (status: string, createdAt: string, total = 50): Order => ({
  id: Math.random().toString(36),
  businessId: 'b',
  customerId: '',
  total,
  items: [],
  channel: 'PDV',
  status,
  createdAt
});

describe('pedidos concluídos nos relatórios', () => {
  it('conta os pedidos finalizados do PDV e do cardápio digital', () => {
    expect(isCompletedOrderStatus('finished')).toBe(true);
    expect(isCompletedOrderStatus('delivered')).toBe(true);
    expect(isCompletedOrderStatus(undefined)).toBe(true);
    expect(isCompletedOrderStatus('cancelled')).toBe(false);
    expect(isCompletedOrderStatus('preparing')).toBe(false);
  });

  it('o resumo de vendas soma os pedidos finalizados e ignora cancelados e em andamento', () => {
    const resumo = getSalesPeriodSummary(
      [
        pedido('finished', '2026-10-23T15:00:00Z', 80),
        pedido('finished', '2026-10-23T18:00:00Z', 40),
        pedido('cancelled', '2026-10-23T18:00:00Z', 999),
        pedido('preparing', '2026-10-23T18:00:00Z', 999)
      ],
      '2026-10-23',
      '2026-10-23'
    );
    expect(resumo.current).toMatchObject({ orders: 2, revenue: 120, averageTicket: 60 });
  });

  it('usa o dia de Brasília: pedido das 22h não vai para o dia seguinte', () => {
    // 23/10 às 22h em Brasília = 24/10 01h em UTC.
    expect(saoPauloDay('2026-10-24T01:00:00Z')).toBe('2026-10-23');
    const resumo = getSalesPeriodSummary([pedido('finished', '2026-10-24T01:00:00Z', 30)], '2026-10-23', '2026-10-23');
    expect(resumo.current.orders).toBe(1);
  });
});
