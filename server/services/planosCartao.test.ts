import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Subscription, User } from '../../src/types';

/** Plano no cartão de crédito (assinatura mensal do Mercado Pago) com a API simulada. */
describe('plano no cartão com cobrança mensal', () => {
  let pasta = '';
  let situacao = 'pending';
  let cobrancas: {
    id: number;
    status: string;
    transaction_amount?: number;
    debit_date?: string;
    payment: { id: number; status: string };
  }[] = [];
  const chamadas: { method: string; url: string; body?: any }[] = [];
  const dono: User = { id: 'u1', name: 'Ana Dona', email: 'ana@loja.com', businessId: 'b1', createdAt: '2026-01-01' };
  const agora = new Date('2026-11-28T15:00:00Z');

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'planos-cartao-'));
    process.env.DELIVERYDQ_DATA_DIR = pasta;
    process.env.MP_PLANOS_ACCESS_TOKEN = 'APP_USR-plataforma-teste';
    process.env.PUBLIC_APP_URL = 'https://deliverydasquebradas.maispedidoai.tech';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(agora);
    situacao = 'pending';
    cobrancas = [];
    chamadas.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const method = init.method ?? 'GET';
        chamadas.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
        const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
        if (method === 'POST' && url.endsWith('/preapproval'))
          return json({ id: 'pre-1', status: 'pending', init_point: 'https://www.mercadopago.com.br/subscriptions/x' });
        if (method === 'PUT' && url.includes('/preapproval/')) return json({ id: 'pre-1', status: 'cancelled' });
        if (url.includes('/preapproval/pre-1')) return json({ id: 'pre-1', status: situacao });
        if (url.includes('/authorized_payments/search')) return json({ results: cobrancas });
        const unica = url.match(/\/authorized_payments\/(\d+)$/);
        if (unica) return json({ ...cobrancas.find((item) => String(item.id) === unica[1]), preapproval_id: 'pre-1' });
        return new Response('{}', { status: 404 });
      })
    );
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    (await import('../database/repository')).closeDatabases();
    for (const key of ['DELIVERYDQ_DATA_DIR', 'MP_PLANOS_ACCESS_TOKEN', 'PUBLIC_APP_URL']) delete process.env[key];
    rmSync(pasta, { recursive: true, force: true });
  });

  it('cria a assinatura, libera 1 mês por cobrança aprovada (uma vez só) e cancela', async () => {
    const { createPlanCard, refreshPlanCard, handleCardWebhook, cancelPlanCard } = await import('./planosCartao');
    const { readCollection } = await import('../database/repository');
    const cartao = await createPlanCard(dono, 'essential', 'Ana@Loja.com', true, agora);
    expect(cartao).toMatchObject({
      status: 'pending',
      amountCents: 12990,
      withPixel: true,
      payerEmail: 'ana@loja.com'
    });
    expect(chamadas[0].body).toMatchObject({
      payer_email: 'ana@loja.com',
      status: 'pending',
      external_reference: `mp-cartao:${cartao.id}`,
      back_url: `https://deliverydasquebradas.maispedidoai.tech/planos?cartao=${cartao.id}`,
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: 129.9, currency_id: 'BRL' }
    });

    // Ainda sem cartão: nada liberado.
    expect((await refreshPlanCard(cartao, agora)).status).toBe('pending');
    expect(await readCollection<Subscription>('subscriptions')).toEqual([]);

    // Cartão aceito e a primeira cobrança aprovada.
    situacao = 'authorized';
    cobrancas = [
      {
        id: 1,
        status: 'processed',
        transaction_amount: 129.9,
        debit_date: '2026-11-28T14:00:00.000Z',
        payment: { id: 91, status: 'approved' }
      }
    ];
    const pago = await refreshPlanCard(cartao, agora);
    await refreshPlanCard(pago, agora); // volta da página e aviso ao mesmo tempo: não soma de novo
    expect(pago).toMatchObject({ status: 'authorized', periodEndsAt: '2026-12-28T15:00:00.000Z' });
    // A cobrança fica guardada com o valor e a data: é a receita do painel de Assinaturas.
    expect(pago.received).toEqual([{ id: '1', amountCents: 12990, paidAt: '2026-11-28T14:00:00.000Z' }]);
    let planos = await readCollection<Subscription>('subscriptions');
    expect(planos.map((item) => [item.planId, item.currentPeriodEndsAt])).toEqual([
      ['essential', '2026-12-28T15:00:00.000Z'],
      ['meta_pixel', '2026-12-28T15:00:00.000Z']
    ]);
    expect(planos[0].externalReference).toBe(`mp-cartao:${cartao.id}`);

    // Mês seguinte: o aviso da cobrança soma mais 1 mês.
    cobrancas.push({ id: 2, status: 'processed', payment: { id: 92, status: 'approved' } });
    expect(await handleCardWebhook('subscription_authorized_payment', '2')).toBe(true);
    expect(await handleCardWebhook('subscription_authorized_payment', '2')).toBe(true);
    planos = await readCollection<Subscription>('subscriptions');
    expect(planos.find((item) => item.planId === 'essential')?.currentPeriodEndsAt).toBe('2027-01-28T15:00:00.000Z');

    // Cobrança recusada não libera nada.
    cobrancas.push({ id: 3, status: 'recycling', payment: { id: 93, status: 'rejected' } });
    await handleCardWebhook('subscription_authorized_payment', '3');
    expect(
      (await readCollection<Subscription>('subscriptions')).find((item) => item.planId === 'essential')
        ?.currentPeriodEndsAt
    ).toBe('2027-01-28T15:00:00.000Z');

    // Cancelar: para de cobrar no Mercado Pago e o plano vale até o fim do que já foi pago.
    expect(await cancelPlanCard(dono.id, agora)).toEqual({ endsAt: '2027-01-28T15:00:00.000Z' });
    expect(chamadas.find((item) => item.method === 'PUT')?.body).toEqual({ status: 'cancelled' });
    const essencial = (await readCollection<Subscription>('subscriptions')).find((item) => item.planId === 'essential');
    expect(essencial).toMatchObject({ status: 'active', renewalCancelled: true });
    expect(await cancelPlanCard(dono.id, agora)).toBeNull();
  });

  it('o Mercado Pago parou de cobrar: o plano vale até o fim do mês pago, mas não diz mais que renova', async () => {
    const { createPlanCard, refreshPlanCard, cancelPlanCard } = await import('./planosCartao');
    const { readCollection } = await import('../database/repository');
    const cartao = await createPlanCard(dono, 'crm', 'ana@loja.com', false, agora);
    situacao = 'authorized';
    cobrancas = [{ id: 1, status: 'processed', payment: { id: 91, status: 'approved' } }];
    const pago = await refreshPlanCard(cartao, agora);
    // Cartão recusado nas tentativas seguintes: o Mercado Pago cancela a assinatura por lá.
    situacao = 'cancelled';
    await refreshPlanCard(pago, agora);
    const crm = (await readCollection<Subscription>('subscriptions')).find((item) => item.planId === 'crm');
    expect(crm).toMatchObject({
      status: 'active',
      renewalCancelled: true,
      currentPeriodEndsAt: '2026-12-28T15:00:00.000Z'
    });
    // Já cancelada lá: o botão de cancelar não dá erro (não há mais o que cancelar aqui).
    expect(await cancelPlanCard(dono.id, agora)).toBeNull();
  });

  it('cobrança atrasada de uma assinatura cancelada soma o mês, mas não volta a dizer que renova', async () => {
    const { createPlanCard, refreshPlanCard, handleCardWebhook, activeCardOf } = await import('./planosCartao');
    const { readCollection } = await import('../database/repository');
    const cartao = await createPlanCard(dono, 'crm', 'ana@loja.com', false, agora);
    situacao = 'authorized';
    cobrancas = [{ id: 1, status: 'processed', payment: { id: 91, status: 'approved' } }];
    await refreshPlanCard(cartao, agora);
    situacao = 'cancelled';
    await refreshPlanCard((await activeCardOf(dono.id))!, agora);
    // O aviso da última cobrança (aprovada antes do cancelamento) chega depois.
    cobrancas.push({ id: 2, status: 'processed', payment: { id: 92, status: 'approved' } });
    expect(await handleCardWebhook('subscription_authorized_payment', '2')).toBe(true);
    const [salvo] = await readCollection<{ status: string }>('plan-card-subscriptions');
    expect(salvo.status).toBe('cancelled');
    const crm = (await readCollection<Subscription>('subscriptions')).find((item) => item.planId === 'crm');
    expect(crm).toMatchObject({ currentPeriodEndsAt: '2027-01-28T15:00:00.000Z', renewalCancelled: true });
    expect(await activeCardOf(dono.id)).toBeUndefined();
  });

  it('recusa e-mail inválido e aviso de assinatura que não é nossa', async () => {
    const { createPlanCard, handleCardWebhook } = await import('./planosCartao');
    await expect(createPlanCard(dono, 'crm', 'sem-arroba')).rejects.toThrow('e-mail');
    expect(await handleCardWebhook('subscription_preapproval', 'outra')).toBe(false);
  });
});
