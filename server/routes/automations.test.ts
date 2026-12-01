import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AbandonedCheckout, Business, MenuProduct, StorefrontOrder, User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
const fetchOriginal = globalThis.fetch;
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const loja = { id: 'b1', userId: 'dono', name: 'Pizzaria Bella' } as Business;
const dono: User = {
  id: 'dono',
  name: 'Marina',
  email: 'marina@exemplo.com',
  businessId: 'b1',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
};
const pizza = {
  id: 'p1',
  businessId: 'b1',
  name: 'Pizza',
  description: '',
  category: 'Pizzas',
  price: 40,
  available: true
} as MenuProduct;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [pizza]);
  await repositorio.writeCollection('whatsapp-connections', [{ id: 'w1', businessId: 'b1', phoneNumberId: '123' }]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) => {
    const texto = corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-session-token': createSession(dono.id), ...cabecalhos },
      body: texto
    });
    const conteudo = await resposta.text();
    const json = (resposta.headers.get('content-type') ?? '').includes('json');
    return { status: resposta.status, corpo: conteudo ? (json ? JSON.parse(conteudo) : conteudo) : null };
  };
  return { ...repositorio, chamar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-automacoes-rotas-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
  process.env.META_APP_SECRET = 'segredo-do-app-da-meta';
  // Nada sai para a internet: só o servidor de teste responde.
  vi.stubGlobal('fetch', (url: string | URL | Request, init?: RequestInit) =>
    String(url).startsWith('http://127.0.0.1')
      ? fetchOriginal(url, init)
      : Promise.reject(new Error(`chamada externa bloqueada no teste: ${String(url)}`))
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('rotas das automações', () => {
  it('começam desligadas; ligar salva, limpa o que vier errado e entra no registro de atividades', async () => {
    const c = await iniciar();
    const inicio = await c.chamar('GET', '/api/automations');
    expect(inicio.status).toBe(200);
    expect(Object.values(inicio.corpo.settings.kinds).every((item) => !(item as { enabled: boolean }).enabled)).toBe(
      true
    );
    expect(inicio.corpo).toMatchObject({ whatsappConnected: true, recent: [] });
    expect(inicio.corpo.settings.origin).toBeUndefined();

    const salvo = await c.chamar('PUT', '/api/automations', {
      ...inicio.corpo.settings,
      sendFrom: 'meia-noite',
      kinds: { ...inicio.corpo.settings.kinds, reactivation: { enabled: true, couponPercent: 15 } }
    });
    expect(salvo.status).toBe(200);
    expect(salvo.corpo.sendFrom).toBe('09:00');
    expect(salvo.corpo.kinds.reactivation).toMatchObject({ enabled: true, couponPercent: 15 });
    const registros = await c.readCollection<{ action: string; details: string }>('activity-log');
    expect(registros.at(-1)).toMatchObject({ action: 'settings.automations', details: 'Cliente sumido: ligada' });
  });

  it('o consentimento do checkout fica no pedido e o link do carrinho guardado devolve só os itens', async () => {
    const c = await iniciar();
    await c.chamar('PUT', '/api/storefront/settings', { pickupEnabled: true, acceptingOrders: true });
    const slug = (await c.chamar('GET', '/api/storefront')).corpo.settings.slug;
    const pedido = await c.chamar('POST', `/api/storefront/public/${slug}/orders`, {
      customerName: 'Ana',
      customerPhone: '21988887777',
      fulfillment: 'pickup',
      payment: 'cash',
      marketingOptIn: true,
      items: [{ productId: 'p1', quantity: 1 }]
    });
    expect(pedido.status).toBe(201);
    expect((await c.readCollection<StorefrontOrder>('storefront-orders'))[0].marketingOptIn).toBe(true);

    await c.writeCollection<AbandonedCheckout>('abandoned-checkouts', [
      {
        id: 'c1',
        businessId: 'b1',
        checkoutId: 'nav-1',
        customerName: 'Bruno',
        customerPhone: '21977776666',
        items: [{ productId: 'p1', name: 'Pizza', quantity: 2, unitPrice: 40 }],
        subtotal: 80,
        fulfillment: 'pickup',
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    ]);
    const guardado = await c.chamar('GET', `/api/storefront/public/${slug}/checkouts/nav-1`);
    expect(guardado).toEqual({ status: 200, corpo: { items: [{ productId: 'p1', quantity: 2 }] } });
    expect((await c.chamar('GET', `/api/storefront/public/${slug}/checkouts/nao-existe`)).status).toBe(404);
  });

  it('"SAIR" no WhatsApp tira o cliente das automações (mensagem assinada pela Meta)', async () => {
    const c = await iniciar();
    const corpo = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '123', display_phone_number: '5521900000000' },
                contacts: [{ wa_id: '5521977776666', profile: { name: 'Bruno' } }],
                messages: [
                  {
                    id: 'wamid.1',
                    from: '5521977776666',
                    type: 'text',
                    text: { body: 'Sair' },
                    timestamp: '1793900000'
                  }
                ]
              }
            }
          ]
        }
      ]
    });
    const assinatura = `sha256=${createHmac('sha256', 'segredo-do-app-da-meta').update(corpo).digest('hex')}`;
    const resposta = await c.chamar('POST', '/api/whatsapp/webhook', corpo, { 'x-hub-signature-256': assinatura });
    expect(resposta.status).toBe(200);
    await expect
      .poll(async () => (await c.readCollection<{ phone: string }>('automation-optouts')).map((item) => item.phone))
      .toEqual(['21977776666']);
  });
});
