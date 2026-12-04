import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { meiaNoiteSP, resumoDoInicio, variacao } from './inicioDoDia';

// Quinta, 3/12/2026, 20h em Brasília (23h UTC).
const AGORA = Date.parse('2026-12-03T23:00:00Z');
const pedido = (createdAt: string, total: number, extra: Partial<StorefrontOrder> = {}) =>
  ({ id: createdAt + total, status: 'finished', createdAt, total, ...extra }) as StorefrontOrder;

describe('início do dia', () => {
  it('meia-noite é no horário de Brasília', () => {
    expect(new Date(meiaNoiteSP(AGORA)).toISOString()).toBe('2026-12-03T03:00:00.000Z');
  });

  it('compara hoje com a mesma quinta da semana passada até a mesma hora', () => {
    const pedidos = [
      pedido('2026-12-03T15:00:00Z', 50),
      pedido('2026-12-03T16:00:00Z', 30, { status: 'cancelled' }),
      pedido('2026-11-26T15:00:00Z', 40),
      // Depois das 20h da quinta passada: fora da comparação justa.
      pedido('2026-11-27T01:00:00Z', 999)
    ];
    const resumo = resumoDoInicio(pedidos, AGORA);
    expect(resumo.hoje).toMatchObject({ vendas: 50, pedidos: 1 });
    expect(resumo.semanaPassada).toMatchObject({ vendas: 40, pedidos: 1 });
    expect(resumo.dias).toHaveLength(7);
    expect(resumo.dias[6]).toEqual({ dia: '2026-12-03', vendas: 50, pedidos: 1 });
  });

  it('o mês vai até agora e o anterior até o mesmo dia', () => {
    const pedidos = [
      pedido('2026-12-01T15:00:00Z', 10),
      pedido('2026-11-02T15:00:00Z', 20),
      pedido('2026-11-20T15:00:00Z', 70)
    ];
    const resumo = resumoDoInicio(pedidos, AGORA);
    expect(resumo.mes.vendas).toBe(10);
    expect(resumo.mesAnterior.vendas).toBe(20);
  });

  it('variação sem base não inventa número', () => {
    expect(variacao(120, 100)).toBe(20);
    expect(variacao(5, 0)).toBeNull();
  });
});
