import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MenuProduct } from '../../src/types';
import type { ParsedMenu } from '../../src/utils/importarCardapio';
import { mergeImported } from '../../src/utils/importarCardapio';

/** A resposta "do Claude" que o teste controla; ela passa pela validação de verdade (menuFromReply). */
let fakeReply: { stop_reason: string; content: { type: string; text: string }[] } | Error = {
  stop_reason: 'end_turn',
  content: []
};
const modelo = (products: unknown[], notes: string[] = []) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify({ products, notes }) }]
});

const originalEnv = {
  data: process.env.MAISPEDIDO_DATA_DIR,
  secret: process.env.SESSION_SECRET,
  secretFile: process.env.MAISPEDIDO_SESSION_SECRET_FILE,
  limit: process.env.MENU_IMPORT_DAILY_LIMIT,
  key: process.env.ANTHROPIC_API_KEY
};
let pasta: string;
let server: Server | undefined;
let fechar: (() => void) | undefined;
let base = '';
let headers: Record<string, string> = {};
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
const foto = { files: [{ name: 'cardapio.jpg', mediaType: 'image/png', data: png }] };

const post = (body: unknown) =>
  fetch(`${base}/api/storefront/catalog/ai-import`, { method: 'POST', headers, body: JSON.stringify(body) });
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-ia-'));
  process.env.MAISPEDIDO_DATA_DIR = join(pasta, 'dados');
  process.env.SESSION_SECRET = 'segredo-de-teste-importar-0123456789';
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = join(pasta, 'secret');
  process.env.MENU_IMPORT_DAILY_LIMIT = '3';
  process.env.ANTHROPIC_API_KEY = 'sk-ant-de-teste';
  fakeReply = modelo([]);
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection('businesses', [
    { id: 'b1', name: 'Pizzaria', description: '', city: 'Recife', state: 'PE' }
  ]);
  await repositorio.writeCollection('users', [
    { id: 'u1', name: 'Dono', email: 'dono@loja.com', businessId: 'b1', createdAt: '' }
  ]);
  await repositorio.writeCollection('menu-products', [
    {
      id: 'existente',
      businessId: 'b1',
      name: 'Pizza Calabresa',
      description: '',
      category: 'Pizzas',
      price: 40,
      available: true
    }
  ]);
  // A chamada ao Claude é trocada por uma resposta simulada; a validação e as rotas são as de verdade.
  const { modelCall } = await import('../services/cardapioIA');
  modelCall.ask = async () => {
    if (fakeReply instanceof Error) throw fakeReply;
    return fakeReply;
  };
  const { createSession } = await import('../auth/session');
  headers = { 'content-type': 'application/json', 'x-session-token': createSession('u1') };
  const { createApp } = await import('../app');
  server = createApp().listen(0);
  await new Promise((resolve) => server!.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)));
  server = undefined;
  fechar?.();
  rmSync(pasta, { recursive: true, force: true });
  restore('MAISPEDIDO_DATA_DIR', originalEnv.data);
  restore('SESSION_SECRET', originalEnv.secret);
  restore('MAISPEDIDO_SESSION_SECRET_FILE', originalEnv.secretFile);
  restore('MENU_IMPORT_DAILY_LIMIT', originalEnv.limit);
  restore('ANTHROPIC_API_KEY', originalEnv.key);
});

describe('importação do cardápio com IA (rota)', () => {
  it('exige login', async () => {
    const resposta = await fetch(`${base}/api/storefront/catalog/ai-import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(foto)
    });
    expect(resposta.status).toBe(401);
  });

  it('desligada (sem IMPORTAR_CARDAPIO_IA=1) nem chama a IA', async () => {
    process.env.IMPORTAR_CARDAPIO_IA = '0';
    try {
      const resposta = await post(foto);
      expect(resposta.status).toBe(404);
      expect(((await resposta.json()) as { message: string }).message).toContain('não está disponível');
    } finally {
      process.env.IMPORTAR_CARDAPIO_IA = '1';
    }
  });

  it('sem a chave da API responde com mensagem clara', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const resposta = await post(foto);
    expect(resposta.status).toBe(501);
    expect(((await resposta.json()) as { message: string }).message).toContain('ANTHROPIC_API_KEY');
    const estado = (await (await fetch(`${base}/api/storefront/catalog/ai-import`, { headers })).json()) as {
      configured: boolean;
    };
    expect(estado.configured).toBe(false);
  });

  it('valida os arquivos enviados', async () => {
    expect((await post({})).status).toBe(400);
    expect(
      (
        await post({
          files: [{ name: 'a.png', mediaType: 'image/png', data: Buffer.from('texto').toString('base64') }]
        })
      ).status
    ).toBe(400);
  });

  it('prévia, importação e nova importação: o cardápio existente é mantido e nada duplica', async () => {
    fakeReply = modelo(
      [
        { name: 'Pizza Calabresa', description: '', category: 'Pizzas', price: 45, optionGroups: [] },
        {
          name: 'Pizza Portuguesa',
          description: 'Presunto e ovo',
          category: 'Pizzas',
          price: 0,
          optionGroups: [
            {
              name: 'Tamanho',
              min: 1,
              max: 1,
              pricing: 'sum',
              options: [
                { name: 'Média', price: 42 },
                { name: 'Grande', price: 55 }
              ]
            }
          ]
        },
        { name: 'Suco', description: '', category: 'Bebidas', price: -3, optionGroups: [] },
        { name: 'Pudim', description: '', category: 'Sobremesas', price: 12.5, optionGroups: [] }
      ],
      ['Rodapé ilegível.']
    );
    const resposta = await post({ ...foto, text: 'Cardápio da casa' });
    expect(resposta.status).toBe(200);
    const menu = (await resposta.json()) as ParsedMenu;
    expect(menu.products.map((item) => item.name)).toEqual(['Pizza Calabresa', 'Pizza Portuguesa', 'Pudim']);
    expect(menu.discarded.map((item) => item.name)).toEqual(['Suco']);
    expect(menu.notes).toEqual(['Rodapé ilegível.']);

    // O painel mescla com o cardápio atual e grava pela rota de sempre.
    const atual = (await (await fetch(`${base}/api/storefront`, { headers })).json()) as { products: MenuProduct[] };
    const mesclado = mergeImported(atual.products, menu.products, () => crypto.randomUUID());
    expect(mesclado.added).toBe(2);
    expect(mesclado.skipped.map((item) => item.name)).toEqual(['Pizza Calabresa']);
    const salvo = await fetch(`${base}/api/storefront/catalog`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ products: mesclado.products })
    });
    expect(salvo.status).toBe(200);
    const final = (await salvo.json()) as MenuProduct[];
    expect(final.map((item) => item.name)).toEqual(['Pizza Calabresa', 'Pizza Portuguesa', 'Pudim']);
    expect(final[0]).toMatchObject({ id: 'existente', price: 40 });
    expect(final[1].optionGroups?.[0].options.map((option) => option.price)).toEqual([42, 55]);

    // Importar o mesmo cardápio de novo não cria nada.
    const outra = (await (await post(foto)).json()) as ParsedMenu;
    const denovo = mergeImported(final, outra.products, () => crypto.randomUUID());
    expect(denovo.added).toBe(0);
    expect(denovo.products).toHaveLength(3);
  });

  it('o catálogo ainda recusa produto sem preço, mesmo que a prévia seja adulterada', async () => {
    const salvo = await fetch(`${base}/api/storefront/catalog`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        products: [
          { name: 'Brinde', category: 'X', price: 0 },
          { name: 'Negativo', category: 'X', price: -5 }
        ]
      })
    });
    expect(salvo.status).toBe(400);
  });

  it('resposta inválida, recusa e falha da API viram mensagens claras e não gastam o limite', async () => {
    fakeReply = { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"products": [' }] };
    const quebrado = await post(foto);
    expect(quebrado.status).toBe(422);
    fakeReply = { stop_reason: 'refusal', content: [] };
    expect((await post(foto)).status).toBe(422);
    fakeReply = modelo(
      [{ name: 'X', description: '', category: 'Y', price: -1, optionGroups: [] }],
      ['Preços ilegíveis.']
    );
    const vazio = await post(foto);
    expect(vazio.status).toBe(422);
    expect(((await vazio.json()) as { message: string }).message).toContain('Preços ilegíveis.');
    fakeReply = new Error('connect ECONNRESET sk-ant-segredo');
    const queda = await post(foto);
    expect(queda.status).toBe(424);
    expect(JSON.stringify(await queda.json())).not.toContain('sk-ant');
    const estado = (await (await fetch(`${base}/api/storefront/catalog/ai-import`, { headers })).json()) as {
      remainingToday: number;
      dailyLimit: number;
    };
    expect(estado).toMatchObject({ remainingToday: 3, dailyLimit: 3 });
  });

  it('limita as importações por dia', async () => {
    fakeReply = modelo([{ name: 'Pudim', description: '', category: 'Sobremesas', price: 12, optionGroups: [] }]);
    for (let i = 0; i < 3; i += 1) expect((await post(foto)).status).toBe(200);
    const quarta = await post(foto);
    expect(quarta.status).toBe(429);
    expect(((await quarta.json()) as { message: string }).message).toContain('3 importações');
  });
});
