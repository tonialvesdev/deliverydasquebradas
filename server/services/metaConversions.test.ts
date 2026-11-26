import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../src/types';
import {
  buildUserData,
  isRelayedEvent,
  normalizePhoneForMeta,
  purchaseEvent,
  safeEventId,
  safeSourceUrl,
  sanitizeCustomData,
  sendMetaEvents,
  sha256,
  splitName
} from './metaConversions';

const order = {
  id: 'abc-123',
  orderNumber: 42,
  businessId: 'loja-1',
  customerName: 'João  da Silva',
  customerPhone: '(11) 98888-7777',
  address: { cep: '01310-100', city: 'São Paulo', state: 'SP' },
  items: [
    { productId: 'p1', name: 'X-Burger', quantity: 2, unitPrice: 25.5, total: 51 },
    { productId: 'p2', name: 'Refri', quantity: 1, unitPrice: 7, total: 7 }
  ],
  total: 63
} as unknown as StorefrontOrder;

describe('Conversions API da Meta', () => {
  it('normaliza o telefone com o 55 do Brasil', () => {
    expect(normalizePhoneForMeta('(11) 98888-7777')).toBe('5511988887777');
    expect(normalizePhoneForMeta('+55 11 98888-7777')).toBe('5511988887777');
    expect(normalizePhoneForMeta('123')).toBe('');
  });

  it('separa o nome sem acento e em minúsculas', () => {
    expect(splitName('  Ana Lúcia  Gonçalves ')).toEqual({ first: 'ana', last: 'goncalves' });
    expect(splitName('Zé')).toEqual({ first: 'ze', last: '' });
  });

  it('manda os dados pessoais só com hash e os do navegador como vieram', () => {
    const data = buildUserData(
      { name: 'João da Silva', phone: '11988887777', city: 'São Paulo', state: 'SP', cep: '01310-100' },
      { ip: '200.1.2.3', userAgent: 'Mozilla', fbp: 'fb.1.1700000000000.123456', fbc: 'lixo' }
    );
    expect(data.ph).toEqual([sha256('5511988887777')]);
    expect(data.fn).toEqual([sha256('joao')]);
    expect(data.ln).toEqual([sha256('silva')]);
    expect(data.ct).toEqual([sha256('saopaulo')]);
    expect(data.st).toEqual([sha256('sp')]);
    expect(data.zp).toEqual([sha256('01310100')]);
    expect(data.country).toEqual([sha256('br')]);
    expect(data.client_ip_address).toBe('200.1.2.3');
    expect(data.fbp).toBe('fb.1.1700000000000.123456');
    // Cookie fora do formato não vai.
    expect(data.fbc).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain('98888');
  });

  it('monta o Purchase com o mesmo id que o Pixel usa no navegador', () => {
    const event = purchaseEvent(order, { eventSourceUrl: 'https://loja.com/cardapio/x#topo' }, 1_700_000_000_000);
    expect(event.event_id).toBe('pedido-abc-123');
    expect(event.event_time).toBe(1_700_000_000);
    expect(event.event_source_url).toBe('https://loja.com/cardapio/x');
    expect(event.custom_data).toMatchObject({
      value: 63,
      currency: 'BRL',
      content_ids: ['p1', 'p2'],
      num_items: 3,
      order_id: '42'
    });
  });

  it('só aceita do navegador eventos, ids, endereços e dados conhecidos', () => {
    expect(isRelayedEvent('AddToCart')).toBe(true);
    expect(isRelayedEvent('Purchase')).toBe(false);
    expect(safeEventId('550e8400-e29b-41d4-a716-446655440000')).toBeTruthy();
    expect(safeEventId('<script>')).toBeUndefined();
    expect(safeSourceUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeCustomData({ value: '12.345', content_ids: ['p1', 5], num_items: 2, extra: 'x' })).toEqual({
      value: 12.35,
      currency: 'BRL',
      content_ids: ['p1'],
      content_type: 'product',
      num_items: 2
    });
    expect(sanitizeCustomData({ value: -1 })).toBeUndefined();
  });

  it('envia ao endpoint do Pixel com o código de teste e devolve o erro da Meta', async () => {
    const calls: { url: string; body: Record<string, unknown>; auth: string }[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      calls.push({
        url,
        body: JSON.parse(String(init.body)),
        auth: String((init.headers as Record<string, string>).Authorization)
      });
      return new Response(JSON.stringify({ events_received: 1, fbtrace_id: 'T' }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await sendMetaEvents({
      pixelId: '123456789',
      accessToken: 'token-secreto',
      graphVersion: 'v23.0',
      testEventCode: 'TEST1',
      events: [purchaseEvent(order, {})],
      fetcher: ok
    });
    expect(result).toEqual({ ok: true, eventsReceived: 1, traceId: 'T' });
    expect(calls[0].url).toBe('https://graph.facebook.com/v23.0/123456789/events');
    expect(calls[0].auth).toBe('Bearer token-secreto');
    expect(calls[0].body.test_event_code).toBe('TEST1');

    const refused = (async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), {
        status: 400
      })) as unknown as typeof fetch;
    expect(await sendMetaEvents({ pixelId: '1', accessToken: 'x', events: [], fetcher: refused })).toEqual({
      ok: false,
      error: 'Invalid OAuth access token'
    });
  });
});
