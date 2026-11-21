import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
const originalSecret = process.env.SESSION_SECRET;
let pasta: string;
let fechar: (() => void) | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../../database/repository');
  fechar = repositorio.closeDatabases;
  return {
    ...repositorio,
    ...(await import('./settings')),
    ...(await import('./charges')),
    ...(await import('./mercadoPago')),
    ...(await import('../liveEvents'))
  };
}

type Chamada = { method: string; url: string; headers: Record<string, string>; body: any };
type Resposta = { status?: number; body?: unknown };

/** fetch simulado: cada chamada passa pelo `responder`, e todas ficam registradas. */
function simularFetch(responder: (chamada: Chamada) => Resposta) {
  const chamadas: Chamada[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const headers = Object.fromEntries(
        Object.entries((init.headers ?? {}) as Record<string, string>).map(([key, value]) => [
          key.toLowerCase(),
          String(value)
        ])
      );
      const chamada: Chamada = {
        method: init.method ?? 'GET',
        url: String(url),
        headers,
        body: init.body ? JSON.parse(String(init.body)) : undefined
      };
      chamadas.push(chamada);
      const { status = 200, body = {} } = responder(chamada);
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    })
  );
  return chamadas;
}

const TOKEN_MP = 'APP_USR-1234567890-token-da-loja-abcd';
const SEGREDO_MP = 'segredo-assinatura-webhook-mp';
const pedido = {
  id: 'pedido-1',
  publicToken: 'tok1',
  businessId: 'b1',
  orderNumber: 2001,
  customerName: 'Ana Souza',
  customerPhone: '11999990000',
  fulfillment: 'pickup',
  items: [{ productId: 'p1', name: 'X-Burguer', quantity: 1, unitPrice: 42.5, total: 42.5 }],
  subtotal: 42.5,
  deliveryFee: 0,
  total: 42.5,
  payment: 'pix',
  pixOnline: true,
  status: 'waiting',
  createdAt: '2026-10-29T12:00:00Z',
  updatedAt: '2026-10-29T12:00:00Z'
};

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-pagamentos-'));
  process.env.MAISPEDIDO_DATA_DIR = join(pasta, 'dados');
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
});

afterEach(() => {
  fechar?.();
  fechar = undefined;
  vi.unstubAllGlobals();
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
  if (originalSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSecret;
});

async function lojaComMercadoPago(extra: Record<string, unknown> = {}) {
  const modulo = await carregar();
  const salvo = await modulo.saveGatewaySettings('b1', {
    pixProvider: 'mercadopago',
    mercadoPago: { accessToken: TOKEN_MP, webhookSecret: SEGREDO_MP, ...extra }
  });
  expect('value' in salvo).toBe(true);
  await modulo.writeCollection('storefront-orders', [pedido]);
  return modulo;
}

const pixCriado = (id = 9001) => ({
  id,
  status: 'pending',
  transaction_amount: 42.5,
  point_of_interaction: { transaction_data: { qr_code: `00020126-pix-${id}`, qr_code_base64: 'iVBOR' } }
});

function assinatura(dataId: string, requestId: string, ts = '1730000000') {
  const v1 = createHmac('sha256', SEGREDO_MP).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest('hex');
  return `ts=${ts},v1=${v1}`;
}

describe('credenciais dos gateways', () => {
  it('ficam criptografadas no banco e o painel só vê o final', async () => {
    const { saveGatewaySettings, gatewaySettingsFor, publicGatewaySettings, readCollection } = await carregar();
    await saveGatewaySettings('b1', {
      pixProvider: 'asaas',
      mercadoPago: { accessToken: TOKEN_MP, webhookSecret: SEGREDO_MP },
      asaas: { apiKey: '$aact_chave_secreta_da_loja', environment: 'producao', webhookToken: 'token-webhook-asaas-123' }
    });
    const bruto = JSON.stringify(await readCollection('payment-gateway-settings'));
    for (const segredo of [TOKEN_MP, SEGREDO_MP, '$aact_chave_secreta_da_loja', 'token-webhook-asaas-123'])
      expect(bruto).not.toContain(segredo);
    const lido = await gatewaySettingsFor('b1');
    expect(lido.mercadoPago.accessToken).toBe(TOKEN_MP);
    expect(lido.asaas).toMatchObject({ apiKey: '$aact_chave_secreta_da_loja', environment: 'producao' });
    const publico = publicGatewaySettings(lido, 'https://loja.exemplo.com');
    expect(JSON.stringify(publico)).not.toContain(TOKEN_MP);
    expect(publico.mercadoPago.accessTokenHint).toBe('••••abcd');
    expect(publico.webhookUrls.asaas).toMatch(
      /^https:\/\/loja\.exemplo\.com\/api\/payments\/webhooks\/asaas\/[\w-]{16,}$/
    );
    expect(publico.pixReady).toBe(true);
  });

  it('credencial vazia mantém a atual e "remove" apaga', async () => {
    const { saveGatewaySettings, gatewaySettingsFor } = await carregar();
    await saveGatewaySettings('b1', { pixProvider: 'mercadopago', mercadoPago: { accessToken: TOKEN_MP } });
    await saveGatewaySettings('b1', { mercadoPago: { accessToken: '' } });
    expect((await gatewaySettingsFor('b1')).mercadoPago.accessToken).toBe(TOKEN_MP);
    expect(await saveGatewaySettings('b1', { pixProvider: 'mercadopago', mercadoPago: { remove: true } })).toEqual({
      error: expect.stringContaining('access token')
    });
    await saveGatewaySettings('b1', { pixProvider: 'none', mercadoPago: { remove: true } });
    expect((await gatewaySettingsFor('b1')).mercadoPago.accessToken).toBe('');
  });

  it('recusa token com formato errado', async () => {
    const { saveGatewaySettings } = await carregar();
    expect(await saveGatewaySettings('b1', { mercadoPago: { accessToken: 'qualquer-coisa' } })).toEqual({
      error: expect.stringContaining('APP_USR-')
    });
  });
});

describe('Pix automático no Mercado Pago', () => {
  it('cria uma cobrança só por pedido, com o total gravado no servidor e chave de idempotência', async () => {
    const { ensurePixCharge, readCollection, findOne } = await lojaComMercadoPago();
    const chamadas = simularFetch(() => ({ status: 201, body: pixCriado() }));
    // Quem chama não manda no valor: mesmo com um total adulterado, vale o do pedido gravado.
    const primeira = await ensurePixCharge({ ...pedido, total: 1 } as never);
    const segunda = await ensurePixCharge(pedido as never);
    expect('charge' in primeira && 'charge' in segunda && primeira.charge.id === segunda.charge.id).toBe(true);
    const criacoes = chamadas.filter((chamada) => chamada.method === 'POST' && chamada.url.endsWith('/v1/payments'));
    expect(criacoes).toHaveLength(1);
    expect(criacoes[0].body).toMatchObject({
      transaction_amount: 42.5,
      payment_method_id: 'pix',
      external_reference: 'pedido-1:1'
    });
    expect(criacoes[0].body.date_of_expiration).toMatch(/-03:00$/);
    expect(criacoes[0].headers['x-idempotency-key']).toBe('pedido-1-pix-1');
    expect(criacoes[0].headers.authorization).toBe(`Bearer ${TOKEN_MP}`);
    expect(await readCollection('online-payments')).toHaveLength(1);
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.onlinePayment).toMatchObject({
      provider: 'mercadopago',
      kind: 'pix',
      status: 'pending',
      amount: 42.5
    });
  });

  it('se o provedor falha, tenta de novo com a mesma chave (sem cobrança duplicada)', async () => {
    const { ensurePixCharge } = await lojaComMercadoPago();
    let falhar = true;
    const chamadas = simularFetch(() =>
      falhar ? { status: 500, body: { message: 'internal_error' } } : { status: 201, body: pixCriado() }
    );
    const falha = await ensurePixCharge(pedido as never);
    expect(falha).toMatchObject({ code: 'provider_failed' });
    falhar = false;
    const ok = await ensurePixCharge(pedido as never, { renew: true });
    expect('charge' in ok && ok.charge.status).toBe('pending');
    const chaves = chamadas
      .filter((chamada) => chamada.method === 'POST')
      .map((chamada) => chamada.headers['x-idempotency-key']);
    expect(chaves).toEqual(['pedido-1-pix-1', 'pedido-1-pix-1']);
  });

  it('Pix expirado: gera outro (nova chave) e cancela o anterior no provedor', async () => {
    const { ensurePixCharge, readCollection, writeCollection } = await lojaComMercadoPago();
    let proximo = 9001;
    const chamadas = simularFetch((chamada) => {
      if (chamada.method === 'POST') return { status: 201, body: pixCriado(proximo++) };
      if (chamada.method === 'GET') return { body: { id: 9001, status: 'pending' } };
      return { body: { id: 9001, status: 'cancelled' } };
    });
    await ensurePixCharge(pedido as never);
    const cobrancas = await readCollection<any>('online-payments');
    await writeCollection(
      'online-payments',
      cobrancas.map((item) => ({ ...item, expiresAt: new Date(Date.now() - 1000).toISOString() }))
    );
    // Sem pedir renovação, devolve o expirado (a tela mostra "Gerar novo Pix").
    const semRenovar = await ensurePixCharge(pedido as never);
    expect('charge' in semRenovar && semRenovar.charge.providerId).toBe('9001');
    const novo = await ensurePixCharge(pedido as never, { renew: true });
    expect('charge' in novo && novo.charge.providerId).toBe('9002');
    expect(
      chamadas.some(
        (chamada) =>
          chamada.method === 'PUT' && chamada.url.endsWith('/v1/payments/9001') && chamada.body.status === 'cancelled'
      )
    ).toBe(true);
    expect(
      chamadas.filter((chamada) => chamada.method === 'POST').map((chamada) => chamada.headers['x-idempotency-key'])
    ).toEqual(['pedido-1-pix-1', 'pedido-1-pix-2']);
  });

  it('pedido cancelado pela mudança de etapa cancela o Pix aberto no provedor', async () => {
    const { ensurePixCharge, readCollection, findOne } = await lojaComMercadoPago();
    const chamadas = simularFetch((chamada) => {
      if (chamada.method === 'POST') return { status: 201, body: pixCriado() };
      if (chamada.method === 'GET') return { body: { id: 9001, status: 'pending' } };
      return { body: { id: 9001, status: 'cancelled' } };
    });
    await ensurePixCharge(pedido as never);
    const { changeOrderStatus } = await import('../../routes/storefront');
    const cancelado = await changeOrderStatus(
      { id: 'b1', userId: 'dono', name: 'Loja' } as never,
      'pedido-1',
      'cancelled'
    );
    expect(cancelado?.status).toBe('cancelled');
    expect(cancelado?.cancelledAt).toBeTruthy();
    // O cancelamento no provedor roda em segundo plano, sem atrasar a resposta ao painel.
    await vi.waitFor(async () =>
      expect((await readCollection<any>('online-payments')).map((item) => item.status)).toEqual(['expired'])
    );
    expect(
      chamadas.some(
        (chamada) =>
          chamada.method === 'PUT' && chamada.url.endsWith('/v1/payments/9001') && chamada.body.status === 'cancelled'
      )
    ).toBe(true);
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.paidAt).toBeUndefined();
    await (await import('../orderEffects')).settleOrderEffects();
  });

  it('webhook com assinatura inválida é recusado sem consultar nada', async () => {
    const { ensurePixCharge, handleMercadoPagoWebhook, gatewaySettingsFor, findOne } = await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    await ensurePixCharge(pedido as never);
    const chamadas = simularFetch(() => ({ body: { id: 9001, status: 'approved', transaction_amount: 42.5 } }));
    const { webhookKey } = await gatewaySettingsFor('b1');
    const status = await handleMercadoPagoWebhook(webhookKey, {
      query: { 'data.id': '9001', type: 'payment' },
      headers: { 'x-signature': 'ts=1730000000,v1=' + '0'.repeat(64), 'x-request-id': 'req-1' },
      body: { type: 'payment', data: { id: '9001' }, action: 'payment.updated' }
    });
    expect(status).toBe(401);
    expect(chamadas).toHaveLength(0);
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.paidAt).toBeUndefined();
  });

  it('webhook válido consulta o pagamento no Mercado Pago, marca pago e avisa o PDV', async () => {
    const { ensurePixCharge, handleMercadoPagoWebhook, gatewaySettingsFor, findOne, subscribeLiveEvents } =
      await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    await ensurePixCharge(pedido as never);
    const chamadas = simularFetch(() => ({
      body: { id: 9001, status: 'approved', transaction_amount: 42.5, date_approved: '2026-10-29T12:05:00.000-03:00' }
    }));
    const avisos: string[] = [];
    const parar = subscribeLiveEvents('b1', (evento) => avisos.push(evento));
    const { webhookKey } = await gatewaySettingsFor('b1');
    const status = await handleMercadoPagoWebhook(webhookKey, {
      query: { 'data.id': '9001', type: 'payment' },
      headers: { 'x-signature': assinatura('9001', 'req-2'), 'x-request-id': 'req-2' },
      body: {}
    });
    parar();
    expect(status).toBe(200);
    expect(chamadas).toEqual([
      expect.objectContaining({ method: 'GET', url: 'https://api.mercadopago.com/v1/payments/9001' })
    ]);
    const pago = await findOne<any>('storefront-orders', 'pedido-1');
    expect(pago?.paidAt).toBe('2026-10-29T12:05:00.000-03:00');
    expect(pago?.onlinePayment).toMatchObject({ status: 'paid' });
    expect(avisos).toContain('orders');
  });

  it('o corpo do aviso não basta: se o provedor diz pendente, o pedido não fica pago', async () => {
    const { ensurePixCharge, handleMercadoPagoWebhook, gatewaySettingsFor, findOne } = await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    await ensurePixCharge(pedido as never);
    simularFetch(() => ({ body: { id: 9001, status: 'pending' } }));
    const { webhookKey } = await gatewaySettingsFor('b1');
    await handleMercadoPagoWebhook(webhookKey, {
      query: { 'data.id': '9001', type: 'payment' },
      headers: { 'x-signature': assinatura('9001', 'req-3'), 'x-request-id': 'req-3' },
      body: { data: { id: '9001' }, status: 'approved' }
    });
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.paidAt).toBeUndefined();
  });

  it('pago com valor menor que o pedido não marca como pago', async () => {
    const { ensurePixCharge, refreshCharge, findOne } = await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    const criado = await ensurePixCharge(pedido as never);
    simularFetch(() => ({ body: { id: 9001, status: 'approved', transaction_amount: 10 } }));
    await refreshCharge((criado as any).charge, { force: true });
    const lido = await findOne<any>('storefront-orders', 'pedido-1');
    expect(lido?.paidAt).toBeUndefined();
    expect(lido?.onlinePayment.message).toContain('diferente do total');
  });

  it('a reconsulta ao provedor respeita o intervalo mínimo', async () => {
    const { ensurePixCharge, pixChargeForOrder } = await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    await ensurePixCharge(pedido as never);
    const chamadas = simularFetch(() => ({ body: { id: 9001, status: 'pending' } }));
    await pixChargeForOrder(pedido as never);
    await pixChargeForOrder(pedido as never);
    expect(chamadas).toHaveLength(0); // acabou de ser criado: a última consulta é recente
  });

  it('valida a assinatura no formato da documentação', async () => {
    const { mpValidSignature } = await carregar();
    expect(mpValidSignature(SEGREDO_MP, assinatura('9001', 'abc'), 'abc', '9001')).toBe(true);
    expect(mpValidSignature(SEGREDO_MP, assinatura('9001', 'abc'), 'outro', '9001')).toBe(false);
    expect(mpValidSignature('outro-segredo', assinatura('9001', 'abc'), 'abc', '9001')).toBe(false);
    // id alfanumérico (Orders): a assinatura vem sobre o id em minúsculas.
    expect(mpValidSignature(SEGREDO_MP, assinatura('ord01abc', 'abc'), 'abc', 'ORD01ABC')).toBe(true);
    expect(mpValidSignature('', assinatura('9001', 'abc'), 'abc', '9001')).toBe(false);
  });
});

describe('Pix automático no Asaas', () => {
  async function lojaComAsaas() {
    const modulo = await carregar();
    await modulo.saveGatewaySettings('b1', {
      pixProvider: 'asaas',
      asaas: { apiKey: '$aact_chave_da_loja', environment: 'sandbox', webhookToken: 'token-do-webhook-asaas' }
    });
    await modulo.writeCollection('storefront-orders', [pedido]);
    return modulo;
  }

  const responderAsaas =
    (pago = false) =>
    (chamada: Chamada): Resposta => {
      if (chamada.url.includes('/customers?')) return { body: { data: [] } };
      if (chamada.url.endsWith('/customers')) return { body: { id: 'cus_1' } };
      if (chamada.url.includes('/payments?externalReference')) return { body: { data: [] } };
      if (chamada.method === 'POST' && chamada.url.endsWith('/payments'))
        return { body: { id: 'pay_1', status: 'PENDING', value: 42.5 } };
      if (chamada.url.endsWith('/pixQrCode')) return { body: { payload: '00020126-asaas', encodedImage: 'iVBOR' } };
      if (chamada.url.endsWith('/payments/pay_1'))
        return { body: { id: 'pay_1', status: pago ? 'RECEIVED' : 'PENDING', value: 42.5 } };
      return { status: 404, body: {} };
    };

  it('cria cliente, cobrança PIX e QR uma vez só, com o valor do servidor', async () => {
    const { ensurePixCharge } = await lojaComAsaas();
    const chamadas = simularFetch(responderAsaas());
    expect(await ensurePixCharge(pedido as never)).toMatchObject({ code: 'document_required' });
    const criado = await ensurePixCharge(pedido as never, { document: '529.982.247-25' });
    await ensurePixCharge(pedido as never, { document: '529.982.247-25' });
    expect('charge' in criado && criado.charge.code).toBe('00020126-asaas');
    const cobrancas = chamadas.filter((chamada) => chamada.method === 'POST' && chamada.url.endsWith('/payments'));
    expect(cobrancas).toHaveLength(1);
    expect(cobrancas[0].body).toMatchObject({
      customer: 'cus_1',
      billingType: 'PIX',
      value: 42.5,
      externalReference: 'pedido-1:1'
    });
    expect(cobrancas[0].url.startsWith('https://api-sandbox.asaas.com/v3')).toBe(true);
    expect(cobrancas[0].headers.access_token).toBe('$aact_chave_da_loja');
    expect(chamadas.find((chamada) => chamada.url.endsWith('/customers'))?.body).toMatchObject({
      cpfCnpj: '52998224725',
      notificationDisabled: true
    });
  });

  it('webhook: token errado é recusado; token certo consulta a cobrança e marca pago', async () => {
    const { ensurePixCharge, handleAsaasWebhook, gatewaySettingsFor, findOne } = await lojaComAsaas();
    simularFetch(responderAsaas());
    await ensurePixCharge(pedido as never, { document: '52998224725' });
    const { webhookKey } = await gatewaySettingsFor('b1');
    const chamadas = simularFetch(responderAsaas(true));
    const corpo = { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', status: 'RECEIVED' } };
    expect(
      await handleAsaasWebhook(webhookKey, { query: {}, headers: { 'asaas-access-token': 'errado' }, body: corpo })
    ).toBe(401);
    expect(chamadas).toHaveLength(0);
    expect(
      await handleAsaasWebhook(webhookKey, {
        query: {},
        headers: { 'asaas-access-token': 'token-do-webhook-asaas' },
        body: corpo
      })
    ).toBe(200);
    expect(chamadas).toEqual([
      expect.objectContaining({ method: 'GET', url: 'https://api-sandbox.asaas.com/v3/payments/pay_1' })
    ]);
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.paidAt).toBeTruthy();
  });
});

describe('estorno', () => {
  it('só com o pedido cancelado, uma vez só e registrando o resultado', async () => {
    const { ensurePixCharge, refreshCharge, refundOrderPayment, writeCollection, readCollection, findOne } =
      await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    const criado = await ensurePixCharge(pedido as never);
    simularFetch(() => ({ body: { id: 9001, status: 'approved', transaction_amount: 42.5 } }));
    await refreshCharge((criado as any).charge, { force: true });
    expect(await refundOrderPayment('b1', 'pedido-1')).toMatchObject({ status: 409 });

    const pedidos = await readCollection<any>('storefront-orders');
    await writeCollection(
      'storefront-orders',
      pedidos.map((item) => ({ ...item, status: 'cancelled' }))
    );
    const chamadas = simularFetch(() => ({ status: 201, body: { id: 77, status: 'approved', amount: 42.5 } }));
    const estorno = await refundOrderPayment('b1', 'pedido-1');
    expect('charge' in estorno && estorno.charge.status).toBe('refunded');
    expect(chamadas).toEqual([
      expect.objectContaining({ method: 'POST', url: 'https://api.mercadopago.com/v1/payments/9001/refunds' })
    ]);
    expect(chamadas[0].headers['x-idempotency-key']).toMatch(/-refund$/);
    const lido = await findOne<any>('storefront-orders', 'pedido-1');
    expect(lido?.onlinePayment).toMatchObject({ status: 'refunded' });
    expect(lido?.paidAt).toBeUndefined();
    // Segundo clique: nada a estornar.
    expect(await refundOrderPayment('b1', 'pedido-1')).toMatchObject({ status: 404 });
    expect(chamadas).toHaveLength(1);
  });

  it('falha no provedor volta a cobrança para paga com a mensagem', async () => {
    const { ensurePixCharge, refreshCharge, refundOrderPayment, writeCollection, readCollection, findOne } =
      await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    const criado = await ensurePixCharge(pedido as never);
    simularFetch(() => ({ body: { id: 9001, status: 'approved', transaction_amount: 42.5 } }));
    await refreshCharge((criado as any).charge, { force: true });
    await writeCollection(
      'storefront-orders',
      (await readCollection<any>('storefront-orders')).map((item) => ({ ...item, status: 'cancelled' }))
    );
    simularFetch(() => ({ status: 400, body: { message: 'insufficient_amount' } }));
    expect(await refundOrderPayment('b1', 'pedido-1')).toMatchObject({
      status: 502,
      error: expect.stringContaining('insufficient_amount')
    });
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.onlinePayment).toMatchObject({
      status: 'paid',
      message: expect.stringContaining('Estorno não feito')
    });
  });
});

describe('estorno automático do Pix', () => {
  async function pixPagoECancelado(cancelledAt = new Date().toISOString()) {
    const modulo = await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    const criado = await modulo.ensurePixCharge(pedido as never);
    simularFetch(() => ({ body: { id: 9001, status: 'approved', transaction_amount: 42.5 } }));
    await modulo.refreshCharge((criado as any).charge, { force: true });
    await modulo.writeCollection(
      'storefront-orders',
      (await modulo.readCollection<any>('storefront-orders')).map((item) => ({
        ...item,
        status: 'cancelled',
        cancelledAt
      }))
    );
    return modulo;
  }

  it('cancelar um pedido pago pelo Pix devolve o valor na hora, sem clique', async () => {
    const { settleCancelledOrderPayment, findOne } = await pixPagoECancelado();
    const chamadas = simularFetch(() => ({ status: 201, body: { id: 77, status: 'approved', amount: 42.5 } }));
    await settleCancelledOrderPayment('b1', 'pedido-1');
    expect(chamadas.filter((c) => c.url.endsWith('/v1/payments/9001/refunds'))).toHaveLength(1);
    expect((await findOne<any>('storefront-orders', 'pedido-1'))?.onlinePayment).toMatchObject({ status: 'refunded' });
  });

  it('se o provedor recusar, tenta de novo depois de 10 minutos, até 24 horas do cancelamento', async () => {
    const modulo = await pixPagoECancelado();
    simularFetch(() => ({ status: 500, body: { message: 'fora do ar' } }));
    await modulo.settleCancelledOrderPayment('b1', 'pedido-1');
    expect((await modulo.findOne<any>('storefront-orders', 'pedido-1'))?.onlinePayment).toMatchObject({
      status: 'paid'
    });
    const chamadas = simularFetch(() => ({ status: 201, body: { id: 78, status: 'approved', amount: 42.5 } }));
    // Logo em seguida: ainda não tenta de novo.
    expect(await modulo.retryCancelledPixRefunds(Date.now())).toHaveLength(0);
    expect(chamadas).toHaveLength(0);
    // 11 minutos depois: estorna.
    const depois = await modulo.retryCancelledPixRefunds(Date.now() + 11 * 60_000);
    expect(depois.map((c) => c.status)).toEqual(['refunded']);
    expect(chamadas).toHaveLength(1);
  });

  it('passadas 24 horas do cancelamento, fica para a equipe estornar pelo botão', async () => {
    const ontem = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const modulo = await pixPagoECancelado(ontem);
    const chamadas = simularFetch(() => ({ status: 201, body: { id: 79, status: 'approved', amount: 42.5 } }));
    expect(await modulo.retryCancelledPixRefunds(Date.now() + 11 * 60_000)).toHaveLength(0);
    expect(chamadas).toHaveLength(0);
  });

  it('pedido pago e não cancelado nunca é estornado', async () => {
    const modulo = await lojaComMercadoPago();
    simularFetch(() => ({ status: 201, body: pixCriado() }));
    const criado = await modulo.ensurePixCharge(pedido as never);
    simularFetch(() => ({ body: { id: 9001, status: 'approved', transaction_amount: 42.5 } }));
    await modulo.refreshCharge((criado as any).charge, { force: true });
    const chamadas = simularFetch(() => ({ status: 201, body: {} }));
    expect(await modulo.retryCancelledPixRefunds(Date.now() + 11 * 60_000)).toHaveLength(0);
    expect(chamadas).toHaveLength(0);
  });
});

describe('maquininha (Mercado Pago Point)', () => {
  const pedidoCartao = {
    ...pedido,
    id: 'pedido-2',
    orderNumber: 2002,
    payment: 'card',
    pixOnline: undefined,
    total: 58.9,
    subtotal: 58.9
  };

  async function lojaComMaquininha() {
    const modulo = await carregar();
    await modulo.saveGatewaySettings('b1', {
      pixProvider: 'none',
      mercadoPago: {
        accessToken: TOKEN_MP,
        webhookSecret: SEGREDO_MP,
        terminalId: 'NEWLAND_N950__N950NCB801293324',
        terminalName: 'Balcão'
      }
    });
    await modulo.writeCollection('storefront-orders', [pedidoCartao]);
    return modulo;
  }

  it('envia o total do pedido para a maquininha uma vez só', async () => {
    const { startPointCharge } = await lojaComMaquininha();
    const chamadas = simularFetch(() => ({
      status: 201,
      body: { id: 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3', status: 'created' }
    }));
    const primeira = await startPointCharge('b1', 'pedido-2', 'debit_card');
    const segunda = await startPointCharge('b1', 'pedido-2', 'debit_card');
    expect('charge' in primeira && 'charge' in segunda && primeira.charge.id === segunda.charge.id).toBe(true);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatchObject({ method: 'POST', url: 'https://api.mercadopago.com/v1/orders' });
    expect(chamadas[0].body).toMatchObject({
      type: 'point',
      transactions: { payments: [{ amount: '58.90' }] },
      config: {
        point: { terminal_id: 'NEWLAND_N950__N950NCB801293324' },
        payment_method: { default_type: 'debit_card' }
      }
    });
    expect(chamadas[0].headers['x-idempotency-key']).toBe('pedido-2-point-1');
  });

  it('cancela a cobrança na maquininha', async () => {
    const { startPointCharge, cancelPointCharge } = await lojaComMaquininha();
    simularFetch(() => ({ status: 201, body: { id: 'ORD1', status: 'created' } }));
    await startPointCharge('b1', 'pedido-2', 'credit_card');
    const chamadas = simularFetch(() => ({ status: 200, body: { id: 'ORD1', status: 'canceled' } }));
    const cancelado = await cancelPointCharge('b1', 'pedido-2');
    expect('charge' in cancelado && cancelado.charge.status).toBe('cancelled');
    expect(chamadas[0]).toMatchObject({ method: 'POST', url: 'https://api.mercadopago.com/v1/orders/ORD1/cancel' });
    expect(chamadas[0].headers['x-allow-cancelable-status']).toBe('at_terminal');
  });

  it('cancelamento já na tela da maquininha fica aguardando a confirmação', async () => {
    const { startPointCharge, cancelPointCharge } = await lojaComMaquininha();
    simularFetch(() => ({ status: 201, body: { id: 'ORD1', status: 'at_terminal' } }));
    await startPointCharge('b1', 'pedido-2', 'credit_card');
    simularFetch(() => ({ status: 202, body: { id: 'ORD1', status: 'at_terminal' } }));
    const pedido = await cancelPointCharge('b1', 'pedido-2');
    expect('charge' in pedido && pedido.charge.status).toBe('pending');
  });

  it('aprovação (webhook de order) consulta a order e marca o pedido como pago', async () => {
    const { startPointCharge, handleMercadoPagoWebhook, gatewaySettingsFor, findOne } = await lojaComMaquininha();
    simularFetch(() => ({ status: 201, body: { id: 'ORD01ABC', status: 'created' } }));
    await startPointCharge('b1', 'pedido-2', 'credit_card');
    const chamadas = simularFetch(() => ({
      body: {
        id: 'ORD01ABC',
        status: 'processed',
        status_detail: 'accredited',
        transactions: { payments: [{ id: 'PAY1', amount: '58.90', status: 'processed' }] }
      }
    }));
    const { webhookKey } = await gatewaySettingsFor('b1');
    const status = await handleMercadoPagoWebhook(webhookKey, {
      query: { 'data.id': 'ORD01ABC', type: 'order' },
      headers: { 'x-signature': assinatura('ord01abc', 'req-9'), 'x-request-id': 'req-9' },
      body: { type: 'order', action: 'order.processed' }
    });
    expect(status).toBe(200);
    expect(chamadas[0]).toMatchObject({ method: 'GET', url: 'https://api.mercadopago.com/v1/orders/ORD01ABC' });
    const pago = await findOne<any>('storefront-orders', 'pedido-2');
    expect(pago?.paidAt).toBeTruthy();
    expect(pago?.onlinePayment).toMatchObject({ kind: 'point', status: 'paid', method: 'credit_card' });
  });

  it('sem maquininha configurada, não cobra', async () => {
    const { saveGatewaySettings, writeCollection, startPointCharge } = await carregar();
    await saveGatewaySettings('b1', { mercadoPago: { accessToken: TOKEN_MP } });
    await writeCollection('storefront-orders', [pedidoCartao]);
    expect(await startPointCharge('b1', 'pedido-2', 'credit_card')).toMatchObject({ status: 400 });
  });
});
