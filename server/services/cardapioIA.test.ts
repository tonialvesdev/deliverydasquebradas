import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dailyImportLimit, IMPORT_LIMITS, menuFromReply, validateImportInput } from './cardapioIA';
import { MenuImportError } from '../../src/utils/importarCardapio';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
const pdf = Buffer.from('%PDF-1.4 conteudo').toString('base64');
const reply = (text: string, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'text', text }] });
const newId = (() => {
  let n = 0;
  return () => `g${++n}`;
})();

describe('envio do cardápio', () => {
  it('aceita fotos, PDF e texto', () => {
    const input = validateImportInput({
      files: [
        { name: 'a.png', mediaType: 'image/png', data: png },
        { name: 'b.jpg', mediaType: 'image/jpeg', data: `data:image/jpeg;base64,${jpeg}` },
        { name: 'c.pdf', mediaType: 'application/pdf', data: pdf }
      ],
      text: ' Pizza 30 '
    });
    expect(input).not.toHaveProperty('error');
    expect((input as { files: unknown[] }).files).toHaveLength(3);
  });

  it('aceita só texto, mas exige alguma coisa', () => {
    expect(validateImportInput({ text: 'Pizza Calabresa R$ 40,00' })).toHaveProperty('files', []);
    expect(validateImportInput({})).toHaveProperty('error');
    expect(validateImportInput({ text: 'curto' })).toHaveProperty('error');
    expect(validateImportInput(null)).toHaveProperty('error');
  });

  it('recusa tipo, conteúdo e quantidade fora do limite', () => {
    expect(
      validateImportInput({ files: [{ name: 'a.exe', mediaType: 'application/x-msdownload', data: png }] })
    ).toHaveProperty('error');
    expect(validateImportInput({ files: [{ name: 'a.png', mediaType: 'image/png', data: jpeg }] })).toHaveProperty(
      'error'
    );
    expect(validateImportInput({ files: [{ name: 'a.pdf', mediaType: 'application/pdf', data: png }] })).toHaveProperty(
      'error'
    );
    expect(
      validateImportInput({ files: [{ name: 'a.png', mediaType: 'image/png', data: 'não é base64!' }] })
    ).toHaveProperty('error');
    expect(validateImportInput({ files: 'x' })).toHaveProperty('error');
    expect(
      validateImportInput({
        files: Array.from({ length: IMPORT_LIMITS.files + 1 }, () => ({
          name: 'a.png',
          mediaType: 'image/png',
          data: png
        }))
      })
    ).toHaveProperty('error');
    expect(validateImportInput({ text: 'x'.repeat(IMPORT_LIMITS.textChars + 1) })).toHaveProperty('error');
  });

  it('recusa arquivo grande demais e soma grande demais', () => {
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(IMPORT_LIMITS.fileBytes)]).toString(
      'base64'
    );
    expect(validateImportInput({ files: [{ name: 'grande.png', mediaType: 'image/png', data: big }] })).toHaveProperty(
      'error'
    );
    const almost = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      Buffer.alloc(IMPORT_LIMITS.fileBytes - 10)
    ]).toString('base64');
    expect(
      validateImportInput({
        files: Array.from({ length: 4 }, () => ({ name: 'a.png', mediaType: 'image/png', data: almost }))
      })
    ).toHaveProperty('error');
  });
});

describe('resposta do modelo', () => {
  it('transforma a resposta válida em itens', () => {
    const menu = menuFromReply(
      reply(
        JSON.stringify({
          products: [{ name: 'Pizza', description: '', category: 'Pizzas', price: 40, optionGroups: [] }],
          notes: []
        })
      ),
      newId
    );
    expect(menu.products).toEqual([{ name: 'Pizza', description: '', category: 'Pizzas', price: 40 }]);
  });

  it('recusa, corte por tamanho, JSON inválido e resposta vazia viram MenuImportError', () => {
    expect(() => menuFromReply(reply('{}', 'refusal'), newId)).toThrow(MenuImportError);
    expect(() => menuFromReply(reply('{"products": [', 'max_tokens'), newId)).toThrow(/grande demais/);
    expect(() => menuFromReply(reply('{"products": ['), newId)).toThrow(MenuImportError);
    expect(() => menuFromReply(reply('Claro! Aqui está o cardápio.'), newId)).toThrow(MenuImportError);
    expect(() => menuFromReply({ stop_reason: 'end_turn', content: [] }, newId)).toThrow(MenuImportError);
  });

  it('preços estranhos da IA não passam', () => {
    const menu = menuFromReply(
      reply(
        JSON.stringify({
          products: [
            { name: 'A', description: '', category: 'X', price: -1, optionGroups: [] },
            { name: 'B', description: '', category: 'X', price: 123456, optionGroups: [] },
            { name: 'C', description: '', category: 'X', price: 9.9, optionGroups: [] }
          ],
          notes: []
        })
      ),
      newId
    );
    expect(menu.products.map((item) => item.name)).toEqual(['C']);
    expect(menu.discarded).toHaveLength(2);
  });
});

describe('limite diário por loja', () => {
  const originalEnv = { dir: process.env.MAISPEDIDO_DATA_DIR, limit: process.env.MENU_IMPORT_DAILY_LIMIT };
  let pasta: string;
  let fechar: (() => void) | undefined;

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'mp-imp-'));
    process.env.MAISPEDIDO_DATA_DIR = pasta;
    process.env.MENU_IMPORT_DAILY_LIMIT = '2';
  });

  afterEach(() => {
    fechar?.();
    rmSync(pasta, { recursive: true, force: true });
    if (originalEnv.dir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
    else process.env.MAISPEDIDO_DATA_DIR = originalEnv.dir;
    if (originalEnv.limit === undefined) delete process.env.MENU_IMPORT_DAILY_LIMIT;
    else process.env.MENU_IMPORT_DAILY_LIMIT = originalEnv.limit;
  });

  async function carregar() {
    vi.resetModules();
    fechar = (await import('../database/repository')).closeDatabases;
    return import('./cardapioIA');
  }

  it('libera o limite por dia, por loja, e devolve quando a IA falha', async () => {
    const { reserveImport, releaseImport, remainingImports, dailyImportLimit: limit } = await carregar();
    expect(limit()).toBe(2);
    const hoje = new Date(2026, 4, 10, 12);
    expect(await reserveImport('loja-a', hoje)).toEqual({ ok: true });
    expect(await reserveImport('loja-a', hoje)).toEqual({ ok: true });
    expect(await reserveImport('loja-a', hoje)).toEqual({ ok: false, limit: 2 });
    expect(await reserveImport('loja-b', hoje)).toEqual({ ok: true });
    expect(await remainingImports('loja-a', hoje)).toBe(0);
    await releaseImport('loja-a', hoje);
    expect(await remainingImports('loja-a', hoje)).toBe(1);
    expect(await reserveImport('loja-a', hoje)).toEqual({ ok: true });
    // No dia seguinte o contador recomeça.
    expect(await reserveImport('loja-a', new Date(2026, 4, 11, 9))).toEqual({ ok: true });
    expect(await remainingImports('loja-a', new Date(2026, 4, 11, 9))).toBe(1);
  });

  it('o padrão é 5 por dia', () => {
    delete process.env.MENU_IMPORT_DAILY_LIMIT;
    expect(dailyImportLimit()).toBe(5);
  });
});
