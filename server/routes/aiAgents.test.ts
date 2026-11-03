import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, StorefrontOrder, User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
const fetchOriginal = globalThis.fetch;
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;
let enviadosParaIA: { url: string; corpo: string }[];

const loja = { id: 'b1', userId: 'dono', name: 'Pizzaria Bella', segment: 'Pizzaria', city: 'Rio' } as Business;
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
  name: 'Pizza Calabresa',
  description: 'Calabresa e cebola',
  category: 'Pizzas',
  price: 49.9,
  available: true
} as MenuProduct;
const pedido = (n: number, parcial: Partial<StorefrontOrder> = {}): StorefrontOrder =>
  ({
    id: `o${n}`,
    publicToken: `t${n}`,
    businessId: 'b1',
    orderNumber: 2000 + n,
    customerName: 'Joana Cliente Sigilosa',
    customerPhone: '21987654321',
    fulfillment: 'delivery',
    address: {
      cep: '22021001',
      street: 'Rua Secreta',
      number: '10',
      complement: '',
      neighborhood: 'Centro',
      city: 'Rio',
      state: 'RJ'
    },
    items: [{ productId: 'p1', name: 'Pizza Calabresa', quantity: 1, unitPrice: 49.9, total: 49.9 }],
    subtotal: 49.9,
    deliveryFee: 7,
    total: 56.9,
    payment: 'pix',
    status: 'finished',
    createdAt: new Date(Date.now() - n * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - n * 86_400_000).toISOString(),
    ...parcial
  }) as StorefrontOrder;

async function iniciar(planoIA = false) {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [pizza]);
  if (planoIA)
    await repositorio.writeCollection('subscriptions', [
      {
        id: 's1',
        userId: 'dono',
        planId: 'crm_ai',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ]);
  await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
    pedido(1),
    pedido(2),
    pedido(3, { status: 'cancelled' })
  ]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown) => {
    const resposta = await fetchOriginal(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-session-token': createSession(dono.id) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json() };
  };
  return { ...repositorio, chamar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-agentes-ia-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = join(pasta, 'segredo');
  for (const chave of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'BFL_API_KEY'])
    delete process.env[chave];
  enviadosParaIA = [];
  // As IAs respondem com textos falsos; o servidor de teste responde normal.
  vi.stubGlobal('fetch', async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    if (url.startsWith('http://127.0.0.1')) return fetchOriginal(entrada, init);
    enviadosParaIA.push({ url, corpo: String(init?.body ?? '') });
    if (url.includes('api.deepseek.com'))
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Margem caiu: revise a taxa.' } }],
          usage: { prompt_tokens: 1, completion_tokens: 1 }
        }),
        { headers: { 'content-type': 'application/json' } }
      );
    throw new Error(`chamada externa inesperada: ${url}`);
  });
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

describe('Equipe de IA', () => {
  it('mostra qual IA cada agente usa e se a chave está configurada', async () => {
    process.env.DEEPSEEK_API_KEY = 'chave-falsa';
    const c = await iniciar();
    const { corpo } = await c.chamar('GET', '/api/ai-agents');
    const por = (id: string) => corpo.agents.find((item: { id: string }) => item.id === id);
    expect(por('bruno')).toMatchObject({
      provider: 'deepseek',
      model: 'deepseek-v4-pro',
      live: true,
      ready: true,
      aggregateOnly: true
    });
    expect(por('leo')).toMatchObject({ provider: 'anthropic', model: 'claude-haiku-5-5', live: true, ready: false });
    expect(por('dante')).toMatchObject({ live: false });
    expect(corpo.images).toEqual({ gpt: false, flux: false });
  });

  it('Bruno (DeepSeek) recebe os números da loja e nenhum dado pessoal de cliente', async () => {
    process.env.DEEPSEEK_API_KEY = 'chave-falsa';
    const c = await iniciar(true);
    const resposta = await c.chamar('POST', '/api/ai-agents/bruno/chat', {
      messages: [
        { role: 'agent', text: 'Olá! Posso analisar seus números.' },
        { role: 'user', text: 'Como está minha margem?' }
      ]
    });
    expect(resposta).toEqual({
      status: 200,
      corpo: { reply: 'Margem caiu: revise a taxa.', provider: 'deepseek', model: 'deepseek-v4-pro' }
    });
    const enviado = enviadosParaIA[0].corpo;
    expect(enviado).toContain('Pizzaria Bella');
    expect(enviado).toContain('2 pedidos');
    expect(enviado).toContain('Cancelados: 1');
    for (const pessoal of ['Joana', 'Sigilosa', '21987654321', '987654321', 'Rua Secreta', 'marina@exemplo.com'])
      expect(enviado).not.toContain(pessoal);
    // A saudação do agente na tela não vai: a conversa começa pela pergunta.
    expect(JSON.parse(enviado).messages.slice(1)).toEqual([{ role: 'user', content: 'Como está minha margem?' }]);
  });

  it('sem a chave da IA, avisa qual falta; agente em preparação e pergunta vazia são recusados', async () => {
    const c = await iniciar();
    const semChave = await c.chamar('POST', '/api/ai-agents/leo/chat', { messages: [{ role: 'user', text: 'Oi' }] });
    expect(semChave.status).toBe(503);
    expect(semChave.corpo).toMatchObject({ notConfigured: true });
    expect(semChave.corpo.message).toContain('ANTHROPIC_API_KEY');
    expect(
      (await c.chamar('POST', '/api/ai-agents/dante/chat', { messages: [{ role: 'user', text: 'Oi' }] })).status
    ).toBe(404);
    expect((await c.chamar('POST', '/api/ai-agents/bruno/chat', { messages: [] })).status).toBe(400);
    expect(enviadosParaIA).toHaveLength(0);
  });

  it('sem limite no plano, vale o teto mensal: passou dele, a IA nem é chamada', async () => {
    // Leo é grátis em todo plano; aqui ele responde pelo DeepSeek, trocado só pela variável de ambiente.
    process.env.DEEPSEEK_API_KEY = 'chave-falsa';
    process.env.AI_AGENT_LEO = 'deepseek:deepseek-v4-pro';
    process.env.AI_FREE_MONTHLY_LIMIT = '1';
    const c = await iniciar();
    const perguntar = () =>
      c.chamar('POST', '/api/ai-agents/leo/chat', { messages: [{ role: 'user', text: 'E agora?' }] });
    const primeira = await perguntar();
    expect(primeira.status).toBe(200);
    expect(primeira.corpo.provider).toBe('deepseek');
    const segunda = await perguntar();
    expect(segunda.status).toBe(429);
    expect(segunda.corpo.message).toContain('Você usou a conversa deste mês');
    expect(enviadosParaIA).toHaveLength(1);
  });
});
