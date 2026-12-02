import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffOrderPayload } from './api/client';

const createStaffOrder = vi.fn();

vi.mock('./api/client', () => {
  class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return { ApiError, api: { createStaffOrder: (payload: unknown) => createStaffOrder(payload) } };
});

const { ApiError } = (await import('./api/client')) as unknown as {
  ApiError: new (message: string, status: number) => Error;
};
const { flushOfflineOrders, pendingOfflineOrders, queueOfflineOrder, isNetworkError } = await import('./offlineOrders');

/** localStorage e eventos mínimos: os testes rodam no Node, sem navegador. */
function fakeWindow() {
  const store = new Map<string, string>();
  const events: string[] = [];
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      }
    },
    dispatchEvent: (event: Event) => {
      events.push(event.type);
      return true;
    }
  });
  vi.stubGlobal(
    'CustomEvent',
    class extends Event {
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        super(type);
        this.detail = init?.detail;
      }
    }
  );
  return { store, events };
}

const payload = (name: string): StaffOrderPayload => ({
  source: 'pdv',
  status: 'waiting',
  customerName: name,
  customerPhone: '',
  fulfillment: 'pickup',
  items: [{ productId: 'p1', name: 'X-Burguer', quantity: 2, unitPrice: 25 }],
  deliveryFee: 0,
  paymentLabel: 'Dinheiro'
});

beforeEach(() => {
  createStaffOrder.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pedidos do PDV sem conexão', () => {
  it('guarda com número provisório, total calculado e um id próprio para não duplicar', () => {
    const { events } = fakeWindow();
    const first = queueOfflineOrder('b1', payload('Ana'), 41, new Date('2026-10-28T12:00:00Z'));
    const second = queueOfflineOrder('b1', payload('Bruno'), 41);
    expect(first).toMatchObject({
      orderNumber: 42,
      total: 50,
      status: 'waiting',
      customerName: 'Ana',
      createdAt: '2026-10-28T12:00:00.000Z'
    });
    expect(first.id).toMatch(/^offline:/);
    expect(second.orderNumber).toBe(43);
    const queue = pendingOfflineOrders('b1');
    expect(queue).toHaveLength(2);
    expect(queue[0].payload).toMatchObject({ externalId: first.id, createdAt: '2026-10-28T12:00:00.000Z' });
    expect(events).toEqual(['deliverydq:offline-orders', 'deliverydq:offline-orders']);
  });

  it('ignora itens quebrados guardados no navegador (sem o pedido provisório)', () => {
    fakeWindow();
    const bom = queueOfflineOrder('b1', payload('Ana'), 41);
    const guardado = JSON.parse(window.localStorage.getItem('deliverydq_pdv_b1_offline_queue')!);
    window.localStorage.setItem(
      'deliverydq_pdv_b1_offline_queue',
      JSON.stringify([{ pendente: true }, null, ...guardado, { externalId: 'x', payload: {} }])
    );
    expect(pendingOfflineOrders('b1').map((item) => item.externalId)).toEqual([bom.id]);
  });

  it('envia na ordem e para no primeiro erro de rede, mantendo o resto na fila', async () => {
    fakeWindow();
    queueOfflineOrder('b1', payload('Ana'), 10);
    queueOfflineOrder('b1', payload('Bruno'), 10);
    createStaffOrder
      .mockResolvedValueOnce({ id: 'srv-1', orderNumber: 12 })
      .mockRejectedValueOnce(new ApiError('sem rede', 0));
    const result = await flushOfflineOrders('b1');
    expect(result?.sent.map((entry) => entry.saved.orderNumber)).toEqual([12]);
    expect(result?.remaining).toBe(1);
    expect(pendingOfflineOrders('b1').map((item) => item.payload.customerName)).toEqual(['Bruno']);
  });

  it('pedido recusado pelo servidor sai da fila e é avisado; sessão expirada fica para depois', async () => {
    fakeWindow();
    queueOfflineOrder('b1', payload('Ana'), 1);
    queueOfflineOrder('b1', payload('Bruno'), 1);
    createStaffOrder
      .mockRejectedValueOnce(new ApiError('Produto inválido', 400))
      .mockRejectedValueOnce(new ApiError('Sessão expirou', 401));
    const result = await flushOfflineOrders('b1');
    expect(result?.rejected).toEqual([expect.objectContaining({ message: 'Produto inválido' })]);
    expect(pendingOfflineOrders('b1').map((item) => item.payload.customerName)).toEqual(['Bruno']);
  });

  it('erro temporário do servidor (500) não descarta o pedido, e os seguintes são enviados', async () => {
    fakeWindow();
    queueOfflineOrder('b1', payload('Ana'), 1);
    queueOfflineOrder('b1', payload('Bruno'), 1);
    createStaffOrder
      .mockRejectedValueOnce(new ApiError('Não foi possível concluir a operação.', 500))
      .mockResolvedValueOnce({ id: 'srv-2', orderNumber: 3 });
    const agora = Date.parse('2026-10-28T12:00:00Z');
    const result = await flushOfflineOrders('b1', agora);
    expect(result?.rejected).toEqual([]);
    expect(result?.sent.map((entry) => entry.provisional.customerName)).toEqual(['Bruno']);
    const [guardado] = pendingOfflineOrders('b1');
    expect(guardado.payload.customerName).toBe('Ana');
    expect(guardado.failedSince).toBe('2026-10-28T12:00:00.000Z');

    // Na tentativa seguinte o servidor aceita: o pedido sobe normalmente.
    createStaffOrder.mockResolvedValueOnce({ id: 'srv-1', orderNumber: 4 });
    const depois = await flushOfflineOrders('b1', agora + 15_000);
    expect(depois?.sent).toHaveLength(1);
    expect(pendingOfflineOrders('b1')).toEqual([]);
  });

  it('erro temporário que dura 24 horas tira o pedido da fila com aviso', async () => {
    fakeWindow();
    queueOfflineOrder('b1', payload('Ana'), 1);
    createStaffOrder.mockRejectedValue(new ApiError('Não foi possível concluir a operação.', 500));
    const agora = Date.parse('2026-10-28T12:00:00Z');
    await flushOfflineOrders('b1', agora);
    const quaseUmDia = await flushOfflineOrders('b1', agora + 23 * 3_600_000);
    expect(quaseUmDia?.rejected).toEqual([]);
    expect(pendingOfflineOrders('b1')).toHaveLength(1);
    const umDia = await flushOfflineOrders('b1', agora + 24 * 3_600_000);
    expect(umDia?.rejected).toEqual([expect.objectContaining({ message: expect.stringContaining('24 horas') })]);
    expect(pendingOfflineOrders('b1')).toEqual([]);
  });

  it('muitas requisições (429): para e mantém todos na fila', async () => {
    fakeWindow();
    queueOfflineOrder('b1', payload('Ana'), 1);
    queueOfflineOrder('b1', payload('Bruno'), 1);
    createStaffOrder.mockRejectedValueOnce(new ApiError('Muitas tentativas.', 429));
    const result = await flushOfflineOrders('b1');
    expect(createStaffOrder).toHaveBeenCalledTimes(1);
    expect(result?.rejected).toEqual([]);
    expect(pendingOfflineOrders('b1')).toHaveLength(2);
  });

  it('só falha de rede ou temporária conta como "sem conexão"', () => {
    expect(isNetworkError(new ApiError('x', 0))).toBe(true);
    expect(isNetworkError(new ApiError('Não foi possível consultar o mapa agora.', 503))).toBe(true);
    expect(isNetworkError(new ApiError('x', 400))).toBe(false);
    expect(isNetworkError(new ApiError('x', 500))).toBe(false);
    expect(isNetworkError(new Error('x'))).toBe(false);
  });

  it('falha temporária com mensagem do servidor não descarta o pedido guardado', async () => {
    fakeWindow();
    queueOfflineOrder('b1', payload('Ana'), 0);
    createStaffOrder.mockRejectedValueOnce(new ApiError('Não foi possível consultar o mapa agora.', 503));
    const result = await flushOfflineOrders('b1');
    expect(result?.rejected).toEqual([]);
    expect(pendingOfflineOrders('b1')).toHaveLength(1);
  });
});
