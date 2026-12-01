import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, StorefrontSettings, User } from '../../src/types';

/** Criação de conta: senha mínima, confirmação do e-mail e o que fica travado até lá. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
const fetchOriginal = globalThis.fetch;
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;
let emails: { to: string[]; subject: string; text: string }[];
let emailFalha = false;

const cadastro = {
  name: 'Ana Dona',
  email: 'ana@loja.com',
  password: 'senha-forte-123',
  businessName: 'Pizzaria Bella'
};

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const { createApp } = await import('../app');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, sessao?: string) => {
    const resposta = await fetchOriginal(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(sessao ? { 'x-session-token': sessao } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: (await resposta.json().catch(() => null)) as Record<string, any> };
  };
  /** Cria a conta e deixa a loja pronta para vender, para o teste olhar só o efeito da confirmação. */
  const criarLoja = async (dados = cadastro) => {
    const resposta = await chamar('POST', '/api/auth/register', dados);
    expect(resposta.status).toBe(201);
    const businessId = resposta.corpo.user.businessId as string;
    const slug = `loja-${businessId.slice(0, 6)}`;
    await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [
      {
        id: businessId,
        businessId,
        slug,
        enabled: true,
        acceptingOrders: true,
        deliveryEnabled: false,
        pickupEnabled: true,
        defaultDeliveryFee: 0,
        minimumOrder: 0,
        estimatedDeliveryMinutes: 50,
        estimatedPickupMinutes: 25,
        updatedAt: new Date().toISOString()
      }
    ]);
    await repositorio.writeCollection<MenuProduct>('menu-products', [
      { id: 'p1', businessId, name: 'Pizza', description: '', category: 'Pizzas', price: 40, available: true }
    ]);
    return { token: resposta.corpo.token as string, businessId, slug };
  };
  return { chamar, criarLoja, repositorio };
}

const linkDoEmail = () => /confirmar-email\/([\w-]+)/.exec(emails.at(-1)?.text ?? '')?.[1] ?? '';
const esperarEmail = async () => {
  for (let i = 0; i < 50 && !emails.length; i++) await new Promise((resolve) => setTimeout(resolve, 20));
};
const pedido = {
  customerName: 'Bruno',
  customerPhone: '21988887777',
  fulfillment: 'pickup',
  payment: 'cash',
  items: [{ productId: 'p1', quantity: 1 }]
};

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-conta-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
  process.env.PUBLIC_APP_URL = 'https://app.exemplo.com';
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  emails = [];
  emailFalha = false;
  vi.stubGlobal('fetch', async (url: string | URL, opcoes?: RequestInit) => {
    if (String(url).includes('api.resend.com')) {
      if (emailFalha) return new Response('{}', { status: 500 });
      emails.push(JSON.parse(String(opcoes?.body)));
      return new Response('{}', { status: 200 });
    }
    return fetchOriginal(url, opcoes);
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

const comEmail = () => {
  process.env.RESEND_API_KEY = 're_teste';
  process.env.EMAIL_FROM = 'Delivery das Quebradas <nao-responda@exemplo.com>';
};

describe('senha da conta nova', () => {
  it('recusa menos de 8 caracteres no cadastro e aceita 8', async () => {
    const { chamar } = await iniciar();
    expect((await chamar('POST', '/api/auth/register', { ...cadastro, password: '1234567' })).status).toBe(400);
    expect((await chamar('POST', '/api/auth/register', { ...cadastro, password: '12345678' })).status).toBe(201);
  });
});

describe('sem envio de e-mail configurado', () => {
  it('a conta não fica pendente e a loja funciona na hora', async () => {
    const { chamar, criarLoja } = await iniciar();
    const { token, slug } = await criarLoja();
    expect(emails).toHaveLength(0);
    expect((await chamar('GET', '/api/dashboard', undefined, token)).corpo.user.emailPending).toBe(false);
    expect((await chamar('GET', `/api/storefront/public/${slug}`)).status).toBe(200);
    expect((await chamar('POST', `/api/storefront/public/${slug}/orders`, pedido)).status).toBe(201);
  });
});

describe('com envio de e-mail configurado', () => {
  it('até confirmar, o cardápio não abre e o pedido é recusado; o link libera os dois e vale uma vez', async () => {
    comEmail();
    const { chamar, criarLoja } = await iniciar();
    const { token, slug } = await criarLoja();
    await esperarEmail();
    expect(emails[0].to).toEqual([cadastro.email]);
    expect(linkDoEmail()).not.toBe('');
    expect(emails[0].text).toContain('https://app.exemplo.com/confirmar-email/');

    expect((await chamar('GET', '/api/dashboard', undefined, token)).corpo.user.emailPending).toBe(true);
    expect((await chamar('GET', `/api/storefront/public/${slug}`)).status).toBe(404);
    expect((await chamar('POST', `/api/storefront/public/${slug}/orders`, pedido)).status).toBe(404);

    const codigo = linkDoEmail();
    expect((await chamar('POST', '/api/auth/email/confirm', { token: 'codigo-errado' })).status).toBe(400);
    expect((await chamar('POST', '/api/auth/email/confirm', { token: codigo })).status).toBe(200);
    expect((await chamar('POST', '/api/auth/email/confirm', { token: codigo })).status).toBe(400);

    expect((await chamar('GET', '/api/dashboard', undefined, token)).corpo.user.emailPending).toBe(false);
    expect((await chamar('GET', `/api/storefront/public/${slug}`)).status).toBe(200);
    expect((await chamar('POST', `/api/storefront/public/${slug}/orders`, pedido)).status).toBe(201);
  });

  it('e-mail que falha não impede o cadastro, e reenviar troca o link: o antigo deixa de valer', async () => {
    comEmail();
    emailFalha = true;
    const { chamar, criarLoja } = await iniciar();
    const { token } = await criarLoja();
    const falhou = await chamar('POST', '/api/auth/email/resend', undefined, token);
    expect(falhou.status).toBe(500);
    expect(falhou.corpo.message).toContain('enviar o e-mail');

    emailFalha = false;
    expect((await chamar('POST', '/api/auth/email/resend', undefined, token)).status).toBe(200);
    const primeiro = linkDoEmail();
    expect((await chamar('POST', '/api/auth/email/resend', undefined, token)).status).toBe(200);
    expect(linkDoEmail()).not.toBe(primeiro);
    expect((await chamar('POST', '/api/auth/email/confirm', { token: primeiro })).status).toBe(400);
    expect((await chamar('POST', '/api/auth/email/confirm', { token: linkDoEmail() })).status).toBe(200);
    expect((await chamar('POST', '/api/auth/email/resend', undefined, token)).status).toBe(409);
  });

  it('redefinir a senha pelo link do e-mail também confirma, porque prova que o endereço é da pessoa', async () => {
    comEmail();
    const { chamar, criarLoja, repositorio } = await iniciar();
    const { token, slug } = await criarLoja();
    const { createPasswordReset } = await import('../auth/passwordReset');
    const [usuario] = await repositorio.readCollection<User>('users');
    const codigo = await createPasswordReset(usuario.id);
    expect(
      (await chamar('POST', '/api/auth/password/reset', { token: codigo, password: 'outra-senha-456' })).status
    ).toBe(200);
    expect((await chamar('GET', `/api/storefront/public/${slug}`)).status).toBe(200);
    void token;
  });

  it('conta antiga, criada antes da confirmação existir, não é travada', async () => {
    comEmail();
    const { chamar, repositorio } = await iniciar();
    await repositorio.writeCollection<User>('users', [
      {
        id: 'antigo',
        name: 'Antigo',
        email: 'antigo@loja.com',
        businessId: 'b1',
        createdAt: '2026-01-01T00:00:00.000Z',
        password: 'x'
      }
    ]);
    await repositorio.writeCollection<Business>('businesses', [
      { id: 'b1', userId: 'antigo', name: 'Loja' } as Business
    ]);
    await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [
      { id: 'b1', businessId: 'b1', slug: 'loja-antiga', enabled: true, acceptingOrders: true } as StorefrontSettings
    ]);
    expect((await chamar('GET', '/api/storefront/public/loja-antiga')).status).toBe(200);
  });
});
