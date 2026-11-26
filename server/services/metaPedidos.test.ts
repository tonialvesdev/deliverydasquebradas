import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StorefrontOrder } from '../../src/types';

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
const originalSecret = process.env.SESSION_SECRET;
let pasta: string;
let fechar: (() => void) | undefined;
let enviados: { event_name: string; event_id?: string }[];

const pedido = (status: StorefrontOrder['status'] = 'waiting') =>
  ({
    id: 'pedido-1',
    orderNumber: 7,
    businessId: 'b1',
    customerName: 'Ana Souza',
    customerPhone: '11988887777',
    items: [{ productId: 'p1', name: 'Pizza', quantity: 1, unitPrice: 50, total: 50 }],
    total: 50,
    status,
    payment: 'cash',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }) as unknown as StorefrontOrder;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const { encryptSecret } = await import('./payments/secrets');
  await repositorio.writeCollection('meta-connections', [
    {
      id: 'b1',
      businessId: 'b1',
      pixelId: '123456789',
      pixelName: 'Pixel',
      pageId: '',
      pageName: '',
      capiToken: encryptSecret('token-de-teste-com-mais-de-20'),
      leadWebhookActive: false,
      createdAt: '',
      updatedAt: ''
    }
  ]);
  return { ...(await import('./meta')), ...(await import('./orderHooks')) };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-meta-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  enviados = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    enviados.push(...JSON.parse(String(init.body)).data);
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
  if (originalSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSecret;
});

describe('compra para a Meta', () => {
  it('pedido feito manda AddPaymentInfo e a compra só sai ao concluir, uma vez', async () => {
    const meta = await carregar();
    await meta.startMetaOrderTracking(pedido(), { ip: '200.1.2.3' });
    expect(enviados.map((event) => event.event_name)).toEqual(['AddPaymentInfo']);
    expect(enviados[0].event_id).toBe('pagamento-pedido-1');

    // Aceito e em preparo: ainda não é compra.
    meta.notifyOrderChange({ order: pedido('preparing'), previousStatus: 'waiting' });
    meta.notifyOrderChange({ order: pedido('finished'), previousStatus: 'delivery' });
    await vi.waitFor(() => expect(enviados.map((event) => event.event_name)).toContain('Purchase'));
    expect(enviados.at(-1)?.event_id).toBe('pedido-pedido-1');

    // Concluir de novo (ou o pagamento chegar depois) não repete a compra.
    await meta.sendMetaPurchaseOnce(pedido('finished'));
    expect(enviados.filter((event) => event.event_name === 'Purchase')).toHaveLength(1);
  });

  it('pagamento online confirmado já conta como compra', async () => {
    const meta = await carregar();
    await meta.startMetaOrderTracking(pedido(), {});
    meta.notifyOrderPaid({ ...pedido(), paidAt: new Date().toISOString() });
    await vi.waitFor(() => expect(enviados.map((event) => event.event_name)).toContain('Purchase'));
  });

  it('pedido cancelado não vira compra', async () => {
    const meta = await carregar();
    await meta.startMetaOrderTracking(pedido(), {});
    meta.notifyOrderChange({ order: pedido('cancelled'), previousStatus: 'waiting' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await meta.sendMetaPurchaseOnce(pedido('finished'));
    expect(enviados.map((event) => event.event_name)).toEqual(['AddPaymentInfo']);
  });
});
