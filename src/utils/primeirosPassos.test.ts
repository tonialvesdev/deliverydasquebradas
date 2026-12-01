import { describe, expect, it } from 'vitest';
import { FIRST_STEPS, progressOf } from './primeirosPassos';

describe('primeiros passos', () => {
  it('conta os passos feitos e só fica completo com todos', () => {
    expect(progressOf({})).toEqual({ count: 0, total: FIRST_STEPS.length, complete: false });
    expect(progressOf({ menu: true, hours: true }).count).toBe(2);
    const todos = Object.fromEntries(FIRST_STEPS.map((step) => [step.id, true]));
    expect(progressOf(todos).complete).toBe(true);
  });

  it('sem o WhatsApp no sistema, os passos dele não aparecem', () => {
    expect(FIRST_STEPS.map((step) => step.id)).not.toContain('whatsapp');
    expect(FIRST_STEPS.map((step) => step.id)).not.toContain('auto-replies');
  });

  it('cada passo tem explicação, como fazer e uma ação', () => {
    for (const step of FIRST_STEPS) {
      expect(step.why.length).toBeGreaterThan(10);
      expect(step.how.length).toBeGreaterThan(0);
      expect(step.action).toBeTruthy();
    }
  });
});
