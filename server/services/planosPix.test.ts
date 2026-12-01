import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Subscription, User } from '../../src/types';
import { addOneMonth, applyPlanPayment, chargeItem } from './planosPix';

const agora = new Date('2026-11-27T15:00:00Z');
const sub = (extra: Partial<Subscription>): Subscription => ({
  id: 's1',
  userId: 'u1',
  planId: 'crm',
  status: 'active',
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  ...extra
});

describe('Pix dos planos: regras', () => {
  it('1 mês depois, no mesmo dia (fim de mês ajusta)', () => {
    expect(addOneMonth(new Date('2026-11-27T15:00:00Z')).toISOString()).toBe('2026-12-27T15:00:00.000Z');
    expect(addOneMonth(new Date('2027-01-31T12:00:00Z')).toISOString().slice(0, 10)).toBe('2027-02-28');
  });

  it('sem plano: começa hoje e vale 1 mês', () => {
    const { items, endsAt } = applyPlanPayment([], 'u1', 'essential', agora);
    expect(endsAt.slice(0, 10)).toBe('2026-12-27');
    expect(items).toEqual([
      expect.objectContaining({ userId: 'u1', planId: 'essential', status: 'active', currentPeriodEndsAt: endsAt })
    ]);
  });

  it('pagar antes de vencer soma 1 mês ao fim do período (não perde dias)', () => {
    const atual = sub({ currentPeriodEndsAt: '2026-12-01T12:00:00.000Z' });
    const { items, endsAt } = applyPlanPayment([atual], 'u1', 'crm', agora);
    expect(endsAt).toBe('2027-01-01T12:00:00.000Z');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 's1', currentPeriodEndsAt: endsAt });
  });

  it('plano vencido: o mês novo conta a partir de hoje', () => {
    const vencido = sub({ currentPeriodEndsAt: '2026-11-01T12:00:00.000Z' });
    const { items, endsAt } = applyPlanPayment([vencido], 'u1', 'crm', agora);
    expect(endsAt.slice(0, 10)).toBe('2026-12-27');
    expect(items.find((item) => item.status === 'active' && item.currentPeriodEndsAt === endsAt)).toBeTruthy();
  });

  it('trocar de plano encerra o plano anterior e não mexe no de outra loja', () => {
    const essencial = sub({ id: 'e', planId: 'essential', currentPeriodEndsAt: '2026-12-10T00:00:00.000Z' });
    const outraLoja = sub({
      id: 'o',
      userId: 'u2',
      planId: 'essential',
      currentPeriodEndsAt: '2026-12-10T00:00:00.000Z'
    });
    const { items } = applyPlanPayment([essencial, outraLoja], 'u1', 'crm_ai', agora);
    expect(items.find((item) => item.id === 'e')).toMatchObject({ status: 'cancelled' });
    expect(items.find((item) => item.id === 'o')).toMatchObject({ status: 'active' });
    expect(items.find((item) => item.planId === 'crm_ai')).toMatchObject({ status: 'active' });
  });
});

describe('Pixel da Meta (adicional do Essencial)', () => {
  it('soma R$ 30 só no Essencial e pode ser pago sozinho', () => {
    expect(chargeItem('essential', true)).toMatchObject({ amountCents: 12990, withPixel: true });
    expect(chargeItem('essential', true).description).toBe('Delivery das Quebradas - plano Essencial + Pixel da Meta (1 mês)');
    expect(chargeItem('essential')).toMatchObject({ amountCents: 9990, withPixel: false });
    // No CRM o Pixel já vem: a caixa não cobra nada a mais.
    expect(chargeItem('crm', true)).toMatchObject({ amountCents: 16990, withPixel: false });
    expect(chargeItem('meta_pixel')).toMatchObject({ amountCents: 3000 });
  });

  it('pagar o Pixel não encerra o plano, e pagar o plano não encerra o Pixel', () => {
    const essencial = sub({ id: 'e', planId: 'essential', currentPeriodEndsAt: '2026-12-10T00:00:00.000Z' });
    const pixel = applyPlanPayment([essencial], 'u1', 'meta_pixel', agora);
    expect(pixel.items.find((item) => item.id === 'e')).toMatchObject({ status: 'active' });
    expect(pixel.items.find((item) => item.planId === 'meta_pixel')).toMatchObject({
      status: 'active',
      currentPeriodEndsAt: '2026-12-27T15:00:00.000Z'
    });
    const plano = applyPlanPayment(pixel.items, 'u1', 'essential', agora);
    expect(plano.items.find((item) => item.planId === 'meta_pixel')).toMatchObject({ status: 'active' });
  });
});

describe('Pix dos planos: fluxo com o Mercado Pago simulado', () => {
  let pasta = '';
  let situacao = 'pending';
  const chamadas: { method: string; url: string; body?: any; headers: Record<string, string> }[] = [];
  const dono: User = {
    id: 'u1',
    name: 'Ana Dona',
    email: 'ana@loja.com',
    businessId: 'b1',
    createdAt: '2026-01-01T00:00:00Z'
  };

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'planos-pix-'));
    process.env.DELIVERYDQ_DATA_DIR = pasta;
    process.env.MP_PLANOS_ACCESS_TOKEN = 'APP_USR-plataforma-teste';
    process.env.MP_PLANOS_WEBHOOK_SECRET = 'segredo-webhook';
    process.env.PUBLIC_APP_URL = 'https://deliverydasquebradas.maispedidoai.tech';
    situacao = 'pending';
    chamadas.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const headers = Object.fromEntries(
          Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])
        );
        const method = init.method ?? 'GET';
        chamadas.push({ method, url, headers, body: init.body ? JSON.parse(String(init.body)) : undefined });
        const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
        if (method === 'POST' && url.endsWith('/v1/payments'))
          return json({
            id: 777 + chamadas.filter((c) => c.method === 'POST').length,
            status: 'pending',
            point_of_interaction: { transaction_data: { qr_code: '00020126pix', qr_code_base64: 'iVBOR' } }
          });
        if (url.includes('/v1/payments/'))
          return json({ id: 778, status: situacao, date_approved: '2026-11-27T12:05:00.000-03:00' });
        return new Response('{}', { status: 404 });
      })
    );
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    (await import('../database/repository')).closeDatabases();
    for (const key of ['DELIVERYDQ_DATA_DIR', 'MP_PLANOS_ACCESS_TOKEN', 'MP_PLANOS_WEBHOOK_SECRET', 'PUBLIC_APP_URL'])
      delete process.env[key];
    rmSync(pasta, { recursive: true, force: true });
  });

  it('gera o Pix com o preço do plano, reaproveita enquanto vale e libera o plano uma vez só', async () => {
    const { createPlanPix, refreshPlanPix } = await import('./planosPix');
    const { readCollection } = await import('../database/repository');
    const pix = await createPlanPix(dono, 'crm', agora);
    expect(pix).toMatchObject({ status: 'pending', amountCents: 16990, qrCode: '00020126pix' });
    const criacao = chamadas.find((c) => c.method === 'POST')!;
    expect(criacao.headers.authorization).toBe('Bearer APP_USR-plataforma-teste');
    expect(criacao.body).toMatchObject({
      transaction_amount: 169.9,
      payment_method_id: 'pix',
      external_reference: `plano:${pix.id}`,
      notification_url: 'https://deliverydasquebradas.maispedidoai.tech/api/billing/mercadopago/webhook?source_news=webhooks',
      payer: { email: 'ana@loja.com', first_name: 'Ana' }
    });
    // Tocar de novo em "Pagar agora" mostra o mesmo Pix (não cria outro).
    expect((await createPlanPix(dono, 'crm', agora)).id).toBe(pix.id);
    expect(chamadas.filter((c) => c.method === 'POST')).toHaveLength(1);

    expect((await refreshPlanPix(pix, agora)).status).toBe('pending');
    situacao = 'approved';
    const pago = await refreshPlanPix(pix, agora);
    expect(pago).toMatchObject({ status: 'paid' });
    expect(pago.periodEndsAt?.slice(0, 10)).toBe('2026-12-27');
    await refreshPlanPix(pix, agora); // aviso repetido
    const planos = await readCollection<Subscription>('subscriptions');
    expect(planos).toHaveLength(1);
    expect(planos[0]).toMatchObject({ planId: 'crm', status: 'active', currentPeriodEndsAt: pago.periodEndsAt });
  });

  it('Essencial com o Pixel no mesmo Pix: os dois vencem no mesmo dia', async () => {
    const { createPlanPix, refreshPlanPix } = await import('./planosPix');
    const { readCollection } = await import('../database/repository');
    const pix = await createPlanPix(dono, 'essential', agora, true);
    expect(pix).toMatchObject({ amountCents: 12990, withPixel: true });
    expect(chamadas.find((c) => c.method === 'POST')!.body).toMatchObject({
      transaction_amount: 129.9,
      description: 'Delivery das Quebradas - plano Essencial + Pixel da Meta (1 mês)'
    });
    // Desmarcar a caixa gera outro Pix, sem o Pixel.
    const semPixel = await createPlanPix(dono, 'essential', agora, false);
    expect(semPixel.id).not.toBe(pix.id);
    expect(semPixel.amountCents).toBe(9990);
    situacao = 'approved';
    const pago = await refreshPlanPix(pix, agora);
    const planos = await readCollection<Subscription>('subscriptions');
    expect(planos.map((item) => [item.planId, item.currentPeriodEndsAt])).toEqual([
      ['essential', pago.periodEndsAt],
      ['meta_pixel', pago.periodEndsAt]
    ]);
  });

  it('webhook: recusa assinatura errada e libera o plano com a certa', async () => {
    const { createPlanPix, handlePlanWebhook } = await import('./planosPix');
    const { readCollection } = await import('../database/repository');
    const pix = await createPlanPix(dono, 'essential', agora);
    const [salvo] = await readCollection<{ mpPaymentId: string }>('plan-charges');
    const dataId = salvo.mpPaymentId;
    situacao = 'approved';
    const ts = '1764250000';
    const v1 = createHmac('sha256', 'segredo-webhook').update(`id:${dataId};request-id:req-1;ts:${ts};`).digest('hex');
    const pedido = { query: { 'data.id': dataId, type: 'payment' }, body: {}, requestId: 'req-1' };
    expect(await handlePlanWebhook({ ...pedido, signature: `ts=${ts},v1=${'0'.repeat(64)}` })).toBe(401);
    expect(await readCollection('subscriptions')).toHaveLength(0);
    expect(await handlePlanWebhook({ ...pedido, signature: `ts=${ts},v1=${v1}` })).toBe(200);
    expect(await readCollection<Subscription>('subscriptions')).toEqual([
      expect.objectContaining({ planId: 'essential', status: 'active' })
    ]);
    expect(pix.id).toBeTruthy();
  });
});
