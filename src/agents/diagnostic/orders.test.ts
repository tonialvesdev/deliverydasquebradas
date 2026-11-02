import { describe, expect, it } from 'vitest';
import { analyzeOrders } from './orders';
import type { Customer, Order } from '../../types';

/** Cria pedidos espalhados por dias da semana, com hora e canal controlados. */
function pedido(
  id: number,
  diaOffset: number,
  hora: number,
  total: number,
  channel: string,
  customerId: string,
  status = 'delivered'
): Order {
  const base = new Date('2026-03-01T12:00:00.000Z');
  const data = new Date(base.getTime() + diaOffset * 24 * 60 * 60 * 1000);
  data.setHours(hora, 0, 0, 0);
  return {
    id: `o${id}`,
    businessId: 'b1',
    customerId,
    total,
    items: ['x'],
    channel,
    status,
    createdAt: data.toISOString()
  };
}

const clientes: Customer[] = [];

describe('análise dos pedidos', () => {
  it('devolve null quando não há pedido', () => {
    expect(analyzeOrders([], clientes)).toBeNull();
  });

  it('ignora pedidos cancelados e com data inválida', () => {
    const pedidos = [
      pedido(1, 0, 20, 50, 'iFood', 'c1'),
      pedido(2, 1, 20, 50, 'iFood', 'c2', 'canceled'),
      { ...pedido(3, 2, 20, 50, 'iFood', 'c3'), createdAt: 'data-invalida' }
    ];
    const resultado = analyzeOrders(pedidos, clientes);
    expect(resultado?.totalOrders).toBe(1);
  });

  it('encontra o dia mais forte e o mais fraco', () => {
    // 4 sábados (dia 0 = domingo na base 2026-03-01) e 1 terça
    const pedidos = [
      pedido(1, 0, 20, 50, 'iFood', 'c1'),
      pedido(2, 0, 20, 50, 'iFood', 'c2'),
      pedido(3, 0, 20, 50, 'iFood', 'c3'),
      pedido(4, 0, 20, 50, 'iFood', 'c4'),
      pedido(5, 2, 20, 50, 'iFood', 'c5')
    ];
    const resultado = analyzeOrders(pedidos, clientes);
    expect(resultado).not.toBeNull();
    expect(resultado!.busiest.orders).toBe(4);
    expect(resultado!.quietest.orders).toBe(1);
    expect(resultado!.busiest.share).toBe(80);
    expect(resultado!.quietest.share).toBe(20);
  });

  it('identifica o horário de pico e o peso do almoço e do jantar', () => {
    const pedidos = [
      pedido(1, 0, 12, 40, 'iFood', 'c1'),
      pedido(2, 1, 20, 40, 'iFood', 'c2'),
      pedido(3, 1, 20, 40, 'iFood', 'c3'),
      pedido(4, 1, 20, 40, 'iFood', 'c4')
    ];
    const resultado = analyzeOrders(pedidos, clientes)!;
    expect(resultado.peakHour).toBe('20h');
    expect(resultado.peakHourShare).toBe(75);
    expect(resultado.lunchShare).toBe(25);
    expect(resultado.dinnerShare).toBe(75);
  });

  it('mede a concentração por canal', () => {
    const pedidos = [
      pedido(1, 0, 20, 30, 'iFood', 'c1'),
      pedido(2, 0, 20, 30, 'iFood', 'c2'),
      pedido(3, 0, 20, 30, 'iFood', 'c3'),
      pedido(4, 0, 20, 30, 'WhatsApp', 'c4')
    ];
    const resultado = analyzeOrders(pedidos, clientes)!;
    expect(resultado.channels[0]).toEqual({ channel: 'iFood', orders: 3, share: 75 });
    expect(resultado.mainChannelShare).toBe(75);
  });

  it('calcula a recompra por cliente dentro do período', () => {
    const pedidos = [
      pedido(1, 0, 20, 30, 'iFood', 'c1'),
      pedido(2, 1, 20, 30, 'iFood', 'c1'),
      pedido(3, 2, 20, 30, 'iFood', 'c2'),
      pedido(4, 3, 20, 30, 'iFood', 'c3')
    ];
    const resultado = analyzeOrders(pedidos, clientes)!;
    expect(resultado.totalCustomers).toBe(3);
    expect(resultado.returningCustomers).toBe(1);
    expect(resultado.returningRate).toBe(33.3);
  });

  it('calcula ticket e média diária e limita a janela aos últimos 30 dias', () => {
    const pedidos = [pedido(1, 0, 20, 40, 'iFood', 'c1'), pedido(2, 1, 20, 60, 'iFood', 'c2')];
    const resultado = analyzeOrders(pedidos, clientes)!;
    expect(resultado.averageTicket).toBe(50);
    expect(resultado.revenue).toBe(100);
    expect(resultado.days).toBe(2);
    expect(resultado.ordersPerDay).toBe(1);

    // Um pedido bem antigo sai da janela de 30 dias.
    const antigo = pedido(3, -60, 20, 999, 'iFood', 'c9');
    const comAntigo = analyzeOrders([antigo, ...pedidos], clientes)!;
    expect(comAntigo.totalOrders).toBe(2);
  });

  it('marca volume baixo quando há poucos pedidos', () => {
    const resultado = analyzeOrders([pedido(1, 0, 20, 40, 'iFood', 'c1')], clientes)!;
    expect(resultado.lowVolume).toBe(true);
  });
});
