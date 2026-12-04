import { describe, expect, it } from 'vitest';
import {
  appendStatusStep,
  mergePrepSuggestion,
  orderTimeline,
  prepSuggestionDiffers,
  preparationTook,
  suggestPrepTimes,
  type StatusStep
} from './linhaDoTempo';

const at = (hhmm: string) => `2026-12-01T${hhmm}:00.000Z`;

describe('histórico de etapas do pedido', () => {
  it('acrescenta cada mudança de etapa uma vez, sem repetir a mesma etapa em seguida', () => {
    let history = appendStatusStep(undefined, 'preparing', at('10:00'));
    history = appendStatusStep(history, 'preparing', at('10:01'));
    history = appendStatusStep(history, 'delivery', at('10:20'));
    expect(history).toEqual([
      { status: 'preparing', at: at('10:00') },
      { status: 'delivery', at: at('10:20') }
    ]);
  });

  it('guarda no máximo 30 passos', () => {
    let history: StatusStep[] = [];
    for (let index = 0; index < 40; index++)
      history = appendStatusStep(history, index % 2 ? 'cancelled' : 'preparing', at('10:00'));
    expect(history).toHaveLength(30);
  });
});

describe('linha do tempo', () => {
  it('mostra cada etapa com a hora em que aconteceu', () => {
    const steps = orderTimeline({
      createdAt: at('10:00'),
      status: 'finished',
      fulfillment: 'delivery',
      statusHistory: [
        { status: 'preparing', at: at('10:02') },
        { status: 'ready', at: at('10:18') },
        { status: 'delivery', at: at('10:25') },
        { status: 'finished', at: at('10:40') }
      ]
    });
    expect(steps.map((step) => [step.label, step.at, step.done])).toEqual([
      ['Pedido feito', at('10:00'), true],
      ['Aceito e em preparo', at('10:02'), true],
      ['Pronto', at('10:18'), true],
      ['Saiu para entrega', at('10:25'), true],
      ['Concluído', at('10:40'), true]
    ]);
    expect(steps.find((step) => step.current)?.id).toBe('finished');
  });

  it('deixa as próximas etapas pendentes e marca a atual', () => {
    const steps = orderTimeline({
      createdAt: at('10:00'),
      status: 'preparing',
      fulfillment: 'pickup',
      statusHistory: [{ status: 'preparing', at: at('10:03') }]
    });
    expect(steps.map((step) => step.done)).toEqual([true, true, false, false]);
    expect(steps[2].label).toBe('Pronto para retirada');
    expect(steps[2].at).toBeUndefined();
    expect(steps.find((step) => step.current)?.id).toBe('preparing');
  });

  it('pedido reaberto não mostra como feita a etapa que ficou para trás', () => {
    const steps = orderTimeline({
      createdAt: at('10:00'),
      status: 'preparing',
      fulfillment: 'delivery',
      statusHistory: [
        { status: 'preparing', at: at('10:02') },
        { status: 'delivery', at: at('10:20') },
        { status: 'preparing', at: at('10:22') }
      ]
    });
    expect(steps[1].at).toBe(at('10:22'));
    expect(steps[3]).toMatchObject({ id: 'delivery', done: false });
  });

  it('retirada e mesa não passam por "saiu para entrega"; as de antes da etapa pronto contam "delivery" como pronto', () => {
    const steps = orderTimeline({
      createdAt: at('10:00'),
      status: 'delivery',
      fulfillment: 'pickup',
      statusHistory: [
        { status: 'preparing', at: at('10:02') },
        { status: 'delivery', at: at('10:15') }
      ]
    });
    expect(steps.map((step) => step.id)).toEqual(['created', 'preparing', 'ready', 'finished']);
    expect(steps[2]).toMatchObject({ label: 'Pronto para retirada', at: at('10:15'), current: true });
  });

  it('pedido cancelado termina em "Cancelado" depois da última etapa alcançada', () => {
    const steps = orderTimeline({
      createdAt: at('10:00'),
      status: 'cancelled',
      fulfillment: 'delivery',
      cancelledAt: at('10:15'),
      statusHistory: [
        { status: 'preparing', at: at('10:02') },
        { status: 'cancelled', at: at('10:15') }
      ]
    });
    expect(steps.map((step) => step.id)).toEqual(['created', 'preparing', 'cancelled']);
    expect(steps[2]).toMatchObject({ at: at('10:15'), current: true });
  });

  it('pedido antigo, sem histórico, usa as horas que já existiam', () => {
    const steps = orderTimeline({
      createdAt: at('09:00'),
      status: 'finished',
      fulfillment: 'delivery',
      acceptedAt: at('09:01'),
      deliveredAt: at('09:40')
    });
    expect(steps[1].at).toBe(at('09:01'));
    expect(steps[3].at).toBeUndefined();
    expect(steps[4].at).toBe(at('09:40'));
  });
});

describe('tempo do pedido', () => {
  it('na entrega conta do aceite até concluir; no balcão, até ficar pronto', () => {
    const history: StatusStep[] = [
      { status: 'preparing', at: at('10:00') },
      { status: 'ready', at: at('10:18') },
      { status: 'delivery', at: at('10:25') },
      { status: 'finished', at: at('10:45') }
    ];
    expect(preparationTook({ status: 'finished', fulfillment: 'delivery', statusHistory: history })).toBe(45);
    expect(preparationTook({ status: 'finished', fulfillment: 'pickup', statusHistory: history })).toBe(18);
    expect(preparationTook({ status: 'preparing', fulfillment: 'pickup', acceptedAt: at('10:00') })).toBeNull();
  });
});

describe('tempo de preparo sugerido', () => {
  const now = Date.parse(at('12:00'));
  const order = (fulfillment: 'delivery' | 'pickup', minutes: number) => ({
    createdAt: at('09:00'),
    status: 'finished' as const,
    fulfillment,
    statusHistory: [
      { status: 'preparing' as const, at: at('09:00') },
      { status: 'delivery' as const, at: new Date(Date.parse(at('09:00')) + minutes * 60_000).toISOString() },
      { status: 'finished' as const, at: new Date(Date.parse(at('09:00')) + minutes * 60_000).toISOString() }
    ]
  });
  const current = { counterMin: 20, counterMax: 40, deliveryMin: 30, deliveryMax: 90 };

  it('sem pedidos suficientes não sugere nada', () => {
    expect(suggestPrepTimes([order('delivery', 30), order('pickup', 10)], current, now)).toBeNull();
  });

  it('usa a mediana como mínimo e o tempo que cobre 8 em cada 10 pedidos como máximo, de 5 em 5 minutos', () => {
    const orders = [22, 25, 28, 30, 31, 33, 35, 41, 44, 60].map((minutes) => order('delivery', minutes));
    const suggestion = suggestPrepTimes(orders, current, now)!;
    expect(suggestion).toMatchObject({ deliveryMin: 35, deliveryMax: 45, samples: { delivery: 10, counter: 0 } });
    // Balcão sem pedidos suficientes continua com o tempo atual.
    expect(suggestion).toMatchObject({ counterMin: 20, counterMax: 40 });
  });

  it('ignora cancelados, pedidos esquecidos abertos e pedidos de mais de 14 dias', () => {
    const old = { ...order('pickup', 10), createdAt: '2026-11-01T09:00:00.000Z' };
    const forgotten = order('pickup', 400);
    const cancelled = { ...order('pickup', 10), status: 'cancelled' as const };
    expect(
      suggestPrepTimes([old, forgotten, cancelled, ...Array(4).fill(order('pickup', 12))], current, now)
    ).toBeNull();
  });
});

describe('sugestão do servidor', () => {
  const atual = { counterMin: 20, counterMax: 40, deliveryMin: 30, deliveryMax: 90 };
  it('mantém o tempo atual do grupo sem pedidos suficientes', () => {
    const vinda = { counterMin: 0, counterMax: 0, deliveryMin: 45, deliveryMax: 60, samples: { counter: 2, delivery: 12 } };
    expect(mergePrepSuggestion(vinda, atual)).toEqual({
      counterMin: 20,
      counterMax: 40,
      deliveryMin: 45,
      deliveryMax: 60,
      samples: { counter: 2, delivery: 12 }
    });
  });
  it('avisa só quando algum tempo se afasta 10 minutos ou mais', () => {
    const perto = { ...atual, deliveryMin: 35, samples: { counter: 9, delivery: 9 } };
    expect(prepSuggestionDiffers(perto, atual)).toBe(false);
    expect(prepSuggestionDiffers({ ...perto, deliveryMax: 60 }, atual)).toBe(true);
  });
});
