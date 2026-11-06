import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Subscription, User } from '../../src/types';
import { applyPaymentEvent, cleanDocument, validWebhookToken } from './billing';

const base: Subscription = {
  id: 's1',
  userId: 'u1',
  planId: 'crm',
  status: 'pending',
  externalReference: 'sub_1',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z'
};
const agora = new Date('2026-10-24T12:00:00Z');

describe('cobrança: regras', () => {
  it('aceita CPF e CNPJ válidos, com ou sem pontuação', () => {
    expect(cleanDocument('529.982.247-25')).toBe('52998224725');
    expect(cleanDocument('11.222.333/0001-81')).toBe('11222333000181');
    expect(cleanDocument('111.111.111-11')).toBe('');
    expect(cleanDocument('529.982.247-24')).toBe('');
    expect(cleanDocument(123)).toBe('');
  });

  it('pagamento confirmado ativa até a próxima mensalidade + 3 dias', () => {
    const ativa = applyPaymentEvent(base, 'PAYMENT_CONFIRMED', { id: 'p', dueDate: '2026-10-24' }, agora)!;
    expect(ativa).toMatchObject({ status: 'active', startedAt: agora.toISOString() });
    expect(ativa.currentPeriodEndsAt?.slice(0, 10)).toBe('2026-11-27');
    // Fim de mês: 31/01 + 1 mês = 28/02.
    expect(
      applyPaymentEvent(
        base,
        'PAYMENT_RECEIVED',
        { id: 'p', dueDate: '2027-01-31' },
        agora
      )!.currentPeriodEndsAt?.slice(0, 10)
    ).toBe('2027-03-03');
  });

  it('aviso repetido ou antigo não encurta o período', () => {
    const ativa = applyPaymentEvent(base, 'PAYMENT_CONFIRMED', { id: 'p', dueDate: '2026-11-24' }, agora)!;
    const repetido = applyPaymentEvent(ativa, 'PAYMENT_CONFIRMED', { id: 'p0', dueDate: '2026-10-24' }, agora)!;
    expect(repetido.currentPeriodEndsAt).toBe(ativa.currentPeriodEndsAt);
  });

  it('vencido vira em atraso; assinatura excluída vira cancelada; outros avisos não mudam nada', () => {
    expect(applyPaymentEvent({ ...base, status: 'active' }, 'PAYMENT_OVERDUE', { id: 'p' }, agora)).toMatchObject({
      status: 'past_due'
    });
    expect(applyPaymentEvent(base, 'SUBSCRIPTION_DELETED', undefined, agora)).toMatchObject({ status: 'cancelled' });
    expect(applyPaymentEvent(base, 'PAYMENT_CREATED', { id: 'p' }, agora)).toBeNull();
    expect(applyPaymentEvent(base, 'PAYMENT_CONFIRMED', { id: 'p', dueDate: 'lixo' }, agora)).toBeNull();
  });

  it('cancelar a renovação mantém o período já pago, mesmo com o aviso de exclusão do Asaas', () => {
    const pago = {
      ...base,
      status: 'active' as const,
      renewalCancelled: true,
      currentPeriodEndsAt: new Date(agora.getTime() + 10 * 86_400_000).toISOString()
    };
    expect(applyPaymentEvent(pago, 'SUBSCRIPTION_DELETED', undefined, agora)).toBeNull();
    // Sem pedido de cancelamento, ou com o período já vencido, a exclusão encerra a assinatura.
    expect(
      applyPaymentEvent({ ...pago, renewalCancelled: undefined }, 'SUBSCRIPTION_DELETED', undefined, agora)
    ).toMatchObject({
      status: 'cancelled'
    });
    expect(
      applyPaymentEvent(
        { ...pago, currentPeriodEndsAt: new Date(agora.getTime() - 1000).toISOString() },
        'SUBSCRIPTION_DELETED',
        undefined,
        agora
      )
    ).toMatchObject({ status: 'cancelled' });
  });

  it('token do aviso', () => {
    process.env.ASAAS_WEBHOOK_TOKEN = 'segredo-123';
    expect(validWebhookToken('segredo-123')).toBe(true);
    expect(validWebhookToken('segredo-12')).toBe(false);
    expect(validWebhookToken(undefined)).toBe(false);
    delete process.env.ASAAS_WEBHOOK_TOKEN;
    expect(validWebhookToken('segredo-123')).toBe(false);
  });
});

describe('cobrança: fluxo com o Asaas simulado', () => {
  let pasta = '';
  const user: User = {
    id: 'u1',
    name: 'Dono',
    email: 'dono@x.com',
    businessId: 'b1',
    createdAt: '2026-01-01T00:00:00.000Z'
  };
  const chamadas: { method: string; url: string; body?: unknown }[] = [];

  beforeEach(() => {
    pasta = mkdtempSync(path.join(tmpdir(), 'maispedido-cobranca-'));
    process.env.MAISPEDIDO_DATA_DIR = pasta;
    process.env.ASAAS_API_KEY = 'chave-teste';
    chamadas.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { method?: string; body?: string }) => {
        const method = init.method ?? 'GET';
        chamadas.push({ method, url, body: init.body ? JSON.parse(init.body) : undefined });
        const json = (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
        if (url.endsWith('/customers')) return json({ id: 'cus_1' });
        if (url.endsWith('/subscriptions') && method === 'POST')
          return json({ id: `sub_${chamadas.filter((c) => c.url.endsWith('/subscriptions')).length}` });
        if (/\/subscriptions\/sub_\d+\/payments$/.test(url))
          return json({ data: [{ id: 'pay_1', invoiceUrl: 'https://pagar.exemplo/abc', dueDate: '2026-10-24' }] });
        if (method === 'DELETE') return json({ deleted: true });
        return json({ errors: [{ description: 'rota não simulada' }] }, 400);
      })
    );
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    (await import('../database/repository')).closeDatabases();
    delete process.env.MAISPEDIDO_DATA_DIR;
    delete process.env.ASAAS_API_KEY;
    rmSync(pasta, { recursive: true, force: true });
  });

  it('cria cliente e assinatura, ativa no pagamento e troca de plano cancelando a antiga', async () => {
    const { startCheckout, handleWebhook } = await import('./billing');
    const { readCollection } = await import('../database/repository');
    const primeira = await startCheckout(user, 'essential', '52998224725');
    expect(primeira.invoiceUrl).toBe('https://pagar.exemplo/abc');
    const assinatura = chamadas.find((c) => c.url.endsWith('/subscriptions') && c.method === 'POST')!.body as Record<
      string,
      unknown
    >;
    expect(assinatura).toMatchObject({
      customer: 'cus_1',
      billingType: 'UNDEFINED',
      value: 99.9,
      cycle: 'MONTHLY',
      externalReference: 'u1:essential'
    });
    expect((await readCollection<Subscription>('subscriptions'))[0]).toMatchObject({
      planId: 'essential',
      status: 'pending',
      externalReference: 'sub_1'
    });

    await handleWebhook({
      event: 'PAYMENT_CONFIRMED',
      payment: { id: 'pay_1', subscription: 'sub_1', dueDate: '2026-10-24' }
    });
    expect((await readCollection<Subscription>('subscriptions'))[0]).toMatchObject({ status: 'active' });

    // Sobe para o CRM: cliente já existe (não cria de novo); ao pagar, o Essencial é cancelado aqui e no Asaas.
    await startCheckout(user, 'crm', '52998224725');
    expect(chamadas.filter((c) => c.url.endsWith('/customers'))).toHaveLength(1);
    await handleWebhook({
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_2', subscription: 'sub_2', dueDate: '2026-10-24' }
    });
    const todas = await readCollection<Subscription>('subscriptions');
    expect(todas.find((s) => s.planId === 'crm')).toMatchObject({ status: 'active' });
    expect(todas.find((s) => s.planId === 'essential')).toMatchObject({ status: 'cancelled' });
    expect(chamadas.some((c) => c.method === 'DELETE' && c.url.endsWith('/subscriptions/sub_1'))).toBe(true);
    // Aviso de assinatura desconhecida é ignorado.
    expect(
      await handleWebhook({
        event: 'PAYMENT_CONFIRMED',
        payment: { id: 'x', subscription: 'sub_99', dueDate: '2026-10-24' }
      })
    ).toMatchObject({ handled: true });
  });
});
