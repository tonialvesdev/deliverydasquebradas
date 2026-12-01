import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  isFrequentCustomer,
  lateMinutes,
  matchesBoardFilters,
  NO_FILTERS,
  operationPulse,
  sortBoardOrders
} from './operacao';
import type { PdvOrder } from './types';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

let next = 100;
const order = (changes: Partial<PdvOrder> = {}): PdvOrder => ({
  id: next++,
  customer: 'Maria Souza',
  customerOrders: 1,
  phone: '11999990000',
  address: 'Rua A, 10',
  items: ['1x Pizza'],
  total: 'R$ 50,00',
  payment: 'Pix',
  time: '11:00',
  stage: 'waiting',
  source: 'Site',
  fulfillment: 'delivery',
  createdAt: minutesAgo(1),
  storefrontOrderId: `pedido-${next}`,
  ...changes
});

describe('pedido atrasado', () => {
  it('novo pedido conta atraso depois de 5 minutos sem aceite', () => {
    expect(lateMinutes(order({ createdAt: minutesAgo(4) }), NOW)).toBe(0);
    expect(lateMinutes(order({ createdAt: minutesAgo(12) }), NOW)).toBe(7);
  });

  it('agendado para depois não está atrasado, mesmo esperando', () => {
    expect(
      lateMinutes(order({ createdAt: minutesAgo(60), scheduledFor: new Date(NOW + 3_600_000).toISOString() }), NOW)
    ).toBe(0);
  });

  it('em preparo, conta a partir do prazo', () => {
    expect(lateMinutes(order({ stage: 'preparing', prepDeadlineAt: NOW + 60_000 }), NOW)).toBe(0);
    expect(lateMinutes(order({ stage: 'preparing', prepDeadlineAt: NOW - 9 * 60_000 }), NOW)).toBe(9);
  });

  it('cancelado ou já em entrega não conta', () => {
    expect(lateMinutes(order({ createdAt: minutesAgo(30), cancelled: true, stage: 'finished' }), NOW)).toBe(0);
    expect(lateMinutes(order({ stage: 'delivery', prepDeadlineAt: NOW - 600_000 }), NOW)).toBe(0);
  });
});

describe('filtros do quadro', () => {
  const ifood = order({ source: 'iFood', fulfillment: 'pickup' });
  const balcao = order({ source: 'PDV', fulfillment: 'table', tableNumber: 4 });
  const agendado = order({ scheduledFor: new Date(NOW + 3_600_000).toISOString() });
  const cancelado = order({ cancelled: true, stage: 'finished' });
  const disputa = order({
    source: 'iFood',
    ifood: {
      orderId: 'x',
      merchantId: 'm',
      displayId: '1234',
      orderType: 'DELIVERY',
      prepaid: true,
      dispute: { id: 'd', createdAt: minutesAgo(1) }
    }
  });

  it('sem filtros, mostra tudo', () => {
    expect([ifood, balcao, agendado, cancelado].every((item) => matchesBoardFilters(item, NO_FILTERS, NOW))).toBe(true);
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
  });

  it('filtra por canal e por tipo de pedido', () => {
    expect(matchesBoardFilters(ifood, { ...NO_FILTERS, channel: 'iFood' }, NOW)).toBe(true);
    expect(matchesBoardFilters(balcao, { ...NO_FILTERS, channel: 'iFood' }, NOW)).toBe(false);
    expect(matchesBoardFilters(balcao, { ...NO_FILTERS, fulfillment: 'table' }, NOW)).toBe(true);
    expect(matchesBoardFilters(ifood, { ...NO_FILTERS, fulfillment: 'delivery' }, NOW)).toBe(false);
  });

  it('filtra por situação', () => {
    const atrasado = order({ createdAt: minutesAgo(20) });
    expect(matchesBoardFilters(atrasado, { ...NO_FILTERS, situation: 'late' }, NOW)).toBe(true);
    expect(matchesBoardFilters(ifood, { ...NO_FILTERS, situation: 'late' }, NOW)).toBe(false);
    expect(matchesBoardFilters(agendado, { ...NO_FILTERS, situation: 'scheduled' }, NOW)).toBe(true);
    expect(matchesBoardFilters(cancelado, { ...NO_FILTERS, situation: 'cancelled' }, NOW)).toBe(true);
    expect(matchesBoardFilters(disputa, { ...NO_FILTERS, situation: 'attention' }, NOW)).toBe(true);
    expect(matchesBoardFilters(ifood, { ...NO_FILTERS, situation: 'attention' }, NOW)).toBe(false);
    expect(activeFilterCount({ channel: 'iFood', fulfillment: 'all', situation: 'late' })).toBe(2);
  });
});

describe('ordem das colunas', () => {
  const a = order({ id: 3, createdAt: minutesAgo(2) });
  const b = order({ id: 1, createdAt: minutesAgo(30) });
  const c = order({ id: 2, createdAt: minutesAgo(10) });

  it('"mais recentes" mantém a ordem do quadro', () => {
    expect(sortBoardOrders([a, b, c], 'recent', NOW)).toEqual([a, b, c]);
  });

  it('ordena por mais antigos, por número e por atraso', () => {
    expect(sortBoardOrders([a, b, c], 'oldest', NOW).map((item) => item.id)).toEqual([1, 2, 3]);
    expect(sortBoardOrders([a, c, b], 'number', NOW).map((item) => item.id)).toEqual([1, 2, 3]);
    expect(sortBoardOrders([a, c, b], 'late', NOW).map((item) => item.id)).toEqual([1, 2, 3]);
  });

  it('a ordem por número usa a comanda do dia quando existe', () => {
    const x = order({ id: 50, ticketNumber: 2 });
    const y = order({ id: 40, ticketNumber: 9 });
    expect(sortBoardOrders([y, x], 'number', NOW)).toEqual([x, y]);
  });
});

describe('termômetro da operação', () => {
  it('tudo em dia: verde e sem recomendações', () => {
    const pulse = operationPulse([order({ stage: 'preparing', prepDeadlineAt: NOW + 600_000 })], {
      autoAccept: false,
      now: NOW
    });
    expect(pulse).toMatchObject({ level: 'ok', waitingTooLong: 0, lateInKitchen: 0, received: 1, tips: [] });
  });

  it('conta os cancelamentos das últimas 2 horas por motivo', () => {
    const pulse = operationPulse(
      [
        order({ cancelled: true, stage: 'finished', cancelReason: 'out_of_stock', cancelledAt: minutesAgo(10) }),
        order({ cancelled: true, stage: 'finished', cancelReason: 'out_of_stock', cancelledAt: minutesAgo(50) }),
        order({
          cancelled: true,
          stage: 'finished',
          source: 'iFood',
          cancelledAt: minutesAgo(20),
          ifood: {
            orderId: 'i',
            merchantId: 'm',
            displayId: '9',
            orderType: 'DELIVERY',
            prepaid: true,
            cancelledByIfood: true
          }
        }),
        // Fora da janela de 2 horas.
        order({
          cancelled: true,
          stage: 'finished',
          cancelReason: 'store_busy',
          createdAt: minutesAgo(300),
          cancelledAt: minutesAgo(200)
        })
      ],
      { autoAccept: true, now: NOW }
    );
    expect(pulse.cancelled.total).toBe(3);
    expect(pulse.cancelled.byReason).toEqual([
      { id: 'out_of_stock', label: 'Produto em falta', count: 2 },
      { id: 'ifood', label: 'Pelo iFood', count: 1 }
    ]);
    expect(pulse.level).toBe('critical');
    expect(pulse.tips.map((tip) => tip.action)).toEqual(['openStock']);
  });

  it('pedidos esperando aceite sugerem o aceite automático (só se estiver desligado)', () => {
    const waiting = [order({ createdAt: minutesAgo(9) })];
    expect(operationPulse(waiting, { autoAccept: false, now: NOW }).tips[0]).toMatchObject({
      action: 'enableAutoAccept'
    });
    expect(operationPulse(waiting, { autoAccept: true, now: NOW }).tips).toEqual([]);
    expect(operationPulse(waiting, { autoAccept: true, now: NOW }).level).toBe('attention');
  });

  it('cozinha atrasada sugere mais tempo de preparo e, se apertar, pausar a loja', () => {
    const late = (minutes: number) => order({ stage: 'preparing', prepDeadlineAt: NOW - minutes * 60_000 });
    const two = operationPulse([late(3), late(8)], { autoAccept: true, now: NOW });
    expect(two.tips.map((tip) => tip.action)).toEqual(['raisePrepTime']);
    const four = operationPulse([late(3), late(8), late(4), late(12)], { autoAccept: true, now: NOW });
    expect(four.tips.map((tip) => tip.action)).toEqual(['raisePrepTime', 'pauseStore']);
    expect(four.level).toBe('critical');
  });

  it('pedidos guardados sem conexão ficam de fora', () => {
    const pulse = operationPulse([order({ offline: true, createdAt: minutesAgo(30) })], {
      autoAccept: false,
      now: NOW
    });
    expect(pulse).toMatchObject({ received: 0, waitingTooLong: 0, level: 'ok' });
  });
});

describe('cliente frequente', () => {
  it('a partir de 5 pedidos na loja (pedidos do iFood não contam: o cliente não tem telefone)', () => {
    expect(isFrequentCustomer(order({ customerOrders: 4 }))).toBe(false);
    expect(isFrequentCustomer(order({ customerOrders: 5 }))).toBe(true);
    expect(isFrequentCustomer(order({ customerOrders: 9, source: 'iFood' }))).toBe(false);
  });
});
