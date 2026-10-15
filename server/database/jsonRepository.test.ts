import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Item = { id: string; name: string; value?: number };

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
let pasta: string;

/**
 * O repositório respeita `MAISPEDIDO_DATA_DIR`, então cada teste roda numa pasta
 * temporária — os dados reais do projeto nunca são tocados.
 */
async function loadRepository() {
  vi.resetModules();
  return import('./jsonRepository');
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-repo-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
});

afterEach(() => {
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
});

describe('repositório JSON', () => {
  it('grava dentro do diretório configurado', async () => {
    const modulo = await loadRepository();
    expect(modulo.dataDirectoryPath()).toBe(pasta);
  });

  it('devolve lista vazia quando o arquivo não existe', async () => {
    const { readCollection } = await loadRepository();
    expect(await readCollection('inexistente')).toEqual([]);
  });

  it('grava e lê de volta o conteúdo', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    const itens: Item[] = [{ id: 'a', name: 'Primeiro' }, { id: 'b', name: 'Segundo' }];

    await writeCollection('coisa', itens);

    expect(await readCollection<Item>('coisa')).toEqual(itens);
    expect(readdirSync(pasta)).toContain('coisa.json');
  });

  it('falha explicitamente quando o arquivo está corrompido', async () => {
    const { readCollection } = await loadRepository();
    writeFileSync(join(pasta, 'quebrado.json'), '{isso não é json', 'utf8');

    await expect(readCollection('quebrado')).rejects.toThrow(/Falha ao ler quebrado\.json/);
  });

  it('falha quando o arquivo não contém uma lista', async () => {
    const { readCollection } = await loadRepository();
    writeFileSync(join(pasta, 'objeto.json'), '{"id":"a"}', 'utf8');

    await expect(readCollection('objeto')).rejects.toThrow(/não contém uma lista/);
  });

  it('não deixa arquivo temporário para trás', async () => {
    const { writeCollection } = await loadRepository();
    await writeCollection('limpo', [{ id: 'a', name: 'A' }]);

    expect(readdirSync(pasta).filter((arquivo) => arquivo.endsWith('.tmp'))).toEqual([]);
    expect(readdirSync(pasta)).toContain('limpo.json');
  });

  it('mantém o arquivo íntegro se a gravação falhar no meio', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    const bom: Item[] = [{ id: 'a', name: 'Bom' }];
    await writeCollection('parcial', bom);

    // Valor que JSON.stringify não consegue representar.
    const circular: Record<string, unknown> = { id: 'b', name: 'Ruim' };
    circular.self = circular;

    await expect(writeCollection('parcial', [circular as unknown as Item])).rejects.toThrow(/Falha ao gravar parcial\.json/);
    expect(await readCollection<Item>('parcial')).toEqual(bom);
    expect(readdirSync(pasta).filter((arquivo) => arquivo.endsWith('.tmp'))).toEqual([]);
  });

  it('não perde alterações em gravações simultâneas na mesma coleção', async () => {
    const { mutateCollection, readCollection } = await loadRepository();
    await mutateCollection<Item, undefined>('contas', () => ({ items: [{ id: 'base', name: 'Base', value: 0 }], result: undefined }));

    // Cada operação soma 1: sem seção crítica o total ficaria abaixo de 30.
    await Promise.all(
      Array.from({ length: 30 }, () =>
        mutateCollection<Item, undefined>('contas', (itens) => {
          const primeiro = itens[0];
          const atualizado = { ...primeiro, value: (primeiro.value ?? 0) + 1 };
          return { items: [atualizado, ...itens.slice(1)], result: undefined };
        })
      )
    );

    const [conta] = await readCollection<Item>('contas');
    expect(conta.value).toBe(30);
    expect(readdirSync(pasta).filter((arquivo) => arquivo.endsWith('.tmp'))).toEqual([]);
  });

  it('mutateCollection devolve null e não grava quando a mutação desiste', async () => {
    const { mutateCollection, readCollection } = await loadRepository();
    const inicial: Item[] = [{ id: 'a', name: 'A' }];
    await mutateCollection<Item, undefined>('lista', () => ({ items: inicial, result: undefined }));

    const resultado = await mutateCollection<Item, string>('lista', () => null);

    expect(resultado).toBeNull();
    expect(await readCollection<Item>('lista')).toEqual(inicial);
  });

  it('devolve o resultado da mutação e persiste a alteração', async () => {
    const { mutateCollection } = await loadRepository();
    const nome = await mutateCollection<Item, string>('nomes', (itens) => {
      const novo = { id: 'x', name: 'Xavier' };
      return { items: [...itens, novo], result: novo.name };
    });

    expect(nome).toBe('Xavier');
    const conteudo = JSON.parse(readFileSync(join(pasta, 'nomes.json'), 'utf8')) as Item[];
    expect(conteudo.map((item) => item.name)).toEqual(['Xavier']);
  });

  it('encontra um item pelo id', async () => {
    const { findOne, writeCollection } = await loadRepository();
    await writeCollection('buscavel', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);

    expect((await findOne<Item>('buscavel', 'b'))?.name).toBe('B');
    expect(await findOne<Item>('buscavel', 'z')).toBeUndefined();
  });
});
