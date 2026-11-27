import { describe, expect, it } from 'vitest';
import { describePlan } from './planos';

const agora = Date.parse('2026-11-27T15:00:00Z');
const plano = (planEndsAt: string, extra = {}) =>
  describePlan(
    { plan: 'crm', planStatus: 'active', planEndsAt, enforced: true, currentPlans: ['crm'], ...extra },
    agora
  );

describe('situação do plano pago mês a mês', () => {
  it('avisa nos últimos 5 dias para pagar de novo', () => {
    expect(plano('2026-11-30T15:00:00Z')).toMatchObject({
      tone: 'warn',
      dueSoon: true,
      detail: expect.stringContaining('Vence em 3 dias')
    });
    expect(plano('2026-11-28T10:00:00Z').detail).toContain('Vence amanhã');
  });

  it('longe do vencimento, ou com renovação automática, não avisa', () => {
    expect(plano('2026-12-20T15:00:00Z')).toMatchObject({ tone: 'ok', detail: expect.stringContaining('Pago até') });
    expect(plano('2026-11-30T15:00:00Z', { planAutomatic: true })).not.toHaveProperty('dueSoon');
  });
});
