import { describe, expect, it } from 'vitest';
import type { Order } from '../../src/types';
import { getSalesPeriodSummary } from './salesPeriod';

const order = (id: string, total: number, createdAt: string, status = 'delivered'): Order => ({
  id,
  businessId: 'business-1',
  customerId: `customer-${id}`,
  total,
  items: [],
  channel: 'WhatsApp',
  status,
  createdAt
});

describe('getSalesPeriodSummary', () => {
  it('calcula o período selecionado e o anterior com a mesma duração', () => {
    const result = getSalesPeriodSummary(
      [
        order('previous', 50, '2026-09-30T15:00:00Z'),
        order('one', 100, '2026-10-01T15:00:00Z'),
        order('two', 200, '2026-10-02T15:00:00Z')
      ],
      '2026-10-01',
      '2026-10-02'
    );

    expect(result.current).toMatchObject({ revenue: 300, orders: 2, averageTicket: 150 });
    expect(result.previous).toMatchObject({ from: '2026-09-29', to: '2026-09-30', revenue: 50, orders: 1 });
  });

  it('ignora pedidos cancelados e respeita o dia de São Paulo', () => {
    const result = getSalesPeriodSummary(
      [order('late', 40, '2026-10-02T02:30:00Z'), order('cancelled', 500, '2026-10-01T18:00:00Z', 'cancelled')],
      '2026-10-01',
      '2026-10-01'
    );

    expect(result.current).toMatchObject({ revenue: 40, orders: 1, averageTicket: 40 });
  });
});
