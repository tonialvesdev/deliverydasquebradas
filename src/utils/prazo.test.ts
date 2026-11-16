import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { DEFAULT_RUSH, kitchenLoad, liveEstimate, rushPaused, sanitizeRush, shouldPauseForRush } from './prazo';

const agora = Date.parse('2026-11-15T20:00:00Z');
const pedido = (parcial: Partial<StorefrontOrder>) => ({ status: 'preparing', ...parcial }) as StorefrontOrder;
const base = { estimatedDeliveryMinutes: 40, estimatedPickupMinutes: 20 };
const ligado = { ...DEFAULT_RUSH, enabled: true, kitchenCapacity: 3, minutesPerExtraOrder: 4 };

describe('prazo pela fila da cozinha', () => {
  it('conta só o que ocupa a cozinha agora', () => {
    expect(
      kitchenLoad(
        [
          pedido({ status: 'waiting' }),
          pedido({ status: 'preparing' }),
          pedido({ status: 'delivery' }),
          pedido({ status: 'finished' }),
          pedido({ status: 'waiting', awaitingPayment: true }),
          pedido({ status: 'waiting', scheduledFor: new Date(agora + 3 * 3_600_000).toISOString() }),
          pedido({ status: 'waiting', scheduledFor: new Date(agora + 30 * 60_000).toISOString() })
        ],
        agora
      )
    ).toBe(3);
  });

  it('desligado ou dentro da capacidade: vale o prazo fixo', () => {
    expect(liveEstimate(base, 10)).toMatchObject({ delivery: 40, pickup: 20, extraMinutes: 0 });
    expect(liveEstimate({ ...base, rush: ligado }, 3)).toMatchObject({ delivery: 40, extraMinutes: 0 });
  });

  it('acima da capacidade soma os minutos por pedido, arredondando para 5', () => {
    // 5 pedidos além dos 3: 5 × 4 = 20 min.
    expect(liveEstimate({ ...base, rush: ligado }, 8)).toMatchObject({ delivery: 60, pickup: 40, extraMinutes: 20 });
    // 1 além: 4 min, arredonda para 5.
    expect(liveEstimate({ ...base, rush: ligado }, 4).extraMinutes).toBe(5);
  });

  it('freio só com limite definido', () => {
    const cheio = liveEstimate({ ...base, rush: ligado }, 12);
    expect(shouldPauseForRush({ rush: ligado }, cheio)).toBe(false);
    expect(shouldPauseForRush({ rush: { ...ligado, pauseAboveMinutes: 70 } }, cheio)).toBe(true);
    expect(shouldPauseForRush({ rush: { ...ligado, pauseAboveMinutes: 90 } }, cheio)).toBe(false);
  });

  it('pausa vale até o horário marcado', () => {
    const rushPause = { until: new Date(agora + 60_000).toISOString(), startedAt: '' };
    expect(rushPaused({ rushPause }, agora)).toBe(true);
    expect(rushPaused({ rushPause }, agora + 120_000)).toBe(false);
    expect(rushPaused({}, agora)).toBe(false);
  });

  it('aceita só valores dentro dos limites', () => {
    expect(sanitizeRush({ enabled: true, kitchenCapacity: 0, minutesPerExtraOrder: 'x', pauseMinutes: 2 })).toEqual({
      ...DEFAULT_RUSH,
      enabled: true
    });
    expect(sanitizeRush({ pauseAboveMinutes: 75.4 }).pauseAboveMinutes).toBe(75);
  });
});
