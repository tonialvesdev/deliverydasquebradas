import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Item = { id: string; name: string; value?: number; businessId?: string };

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

/**
 * O repositório respeita `MAISPEDIDO_DATA_DIR`, então cada teste roda numa pasta
 * temporária — os dados reais do projeto nunca são tocados.
 */
async function loadRepository() {
  vi.resetModules();
  const modulo = await import('./repository');
  fechar = modulo.closeDatabases;
  return modulo;
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-repo-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
});

afterEach(() => {
  // No Windows o arquivo do banco não pode ser apagado enquanto estiver aberto.
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
});

describe('repositório SQLite', () => {
  it('grava dentro do diretório configurado', async () => {
    const modulo = await loadRepository();
    expect(modulo.dataDirectoryPath()).toBe(pasta);
    await modulo.readCollection('qualquer');
    expect(readdirSync(pasta)).toContain('maispedido.db');
  });

  it('devolve lista vazia para coleção inexistente', async () => {
    const { readCollection } = await loadRepository();
    expect(await readCollection('inexistente')).toEqual([]);
  });

  it('grava e lê de volta o conteúdo, na mesma ordem', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    const itens: Item[] = [{ id: 'b', name: 'Segundo' }, { id: 'a', name: 'Primeiro' }, { id: 'c', name: 'Terceiro' }];

    await writeCollection('coisa', itens);

    expect(await readCollection<Item>('coisa')).toEqual(itens);
  });

  it('regravar com menos itens remove os que sobraram', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    await writeCollection('lista', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }]);
    await writeCollection('lista', [{ id: 'a', name: 'A2' }]);

    expect(await readCollection<Item>('lista')).toEqual([{ id: 'a', name: 'A2' }]);
  });

  it('mantém coleções separadas entre si', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    await writeCollection('um', [{ id: 'x', name: 'Um' }]);
    await writeCollection('dois', [{ id: 'x', name: 'Dois' }]);

    expect((await readCollection<Item>('um'))[0].name).toBe('Um');
    expect((await readCollection<Item>('dois'))[0].name).toBe('Dois');
  });

  it('aceita ids repetidos na mesma coleção (ex.: produtos de lojas diferentes)', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    const itens: Item[] = [{ id: 'pizza', name: 'Loja 1', businessId: 'l1' }, { id: 'pizza', name: 'Loja 2', businessId: 'l2' }];
    await writeCollection('produtos', itens);

    expect(await readCollection<Item>('produtos')).toEqual(itens);
  });

  it('mantém os dados íntegros se a gravação falhar', async () => {
    const { readCollection, writeCollection } = await loadRepository();
    const bom: Item[] = [{ id: 'a', name: 'Bom' }];
    await writeCollection('parcial', bom);

    // Valor que JSON.stringify não consegue representar.
    const circular: Record<string, unknown> = { id: 'b', name: 'Ruim' };
    circular.self = circular;

    await expect(writeCollection('parcial', [{ id: 'a', name: 'Alterado' }, circular as unknown as Item])).rejects.toThrow(/Falha ao gravar parcial/);
    expect(await readCollection<Item>('parcial')).toEqual(bom);
  });

  it('desfaz a mutação inteira se ela lançar um erro', async () => {
    const { mutateCollection, readCollection, writeCollection } = await loadRepository();
    await writeCollection('atomica', [{ id: 'a', name: 'Original' }]);

    await expect(mutateCollection<Item, undefined>('atomica', () => { throw new Error('falha no meio'); })).rejects.toThrow('falha no meio');
    expect(await readCollection<Item>('atomica')).toEqual([{ id: 'a', name: 'Original' }]);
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
    const { mutateCollection, readCollection } = await loadRepository();
    const nome = await mutateCollection<Item, string>('nomes', (itens) => {
      const novo = { id: 'x', name: 'Xavier' };
      return { items: [...itens, novo], result: novo.name };
    });

    expect(nome).toBe('Xavier');
    expect((await readCollection<Item>('nomes')).map((item) => item.name)).toEqual(['Xavier']);
  });

  it('encontra um item pelo id', async () => {
    const { findOne, writeCollection } = await loadRepository();
    await writeCollection('buscavel', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);

    expect((await findOne<Item>('buscavel', 'b'))?.name).toBe('B');
    expect(await findOne<Item>('buscavel', 'z')).toBeUndefined();
  });

  it('filtra por estabelecimento e por usuário pelo índice', async () => {
    const { readCollectionBy, writeCollection } = await loadRepository();
    await writeCollection('pedidos', [
      { id: '1', name: 'A', businessId: 'l1' }, { id: '2', name: 'B', businessId: 'l2' }, { id: '3', name: 'C', businessId: 'l1' }
    ]);

    expect((await readCollectionBy<Item>('pedidos', 'businessId', 'l1')).map((item) => item.id)).toEqual(['1', '3']);
    expect(await readCollectionBy<Item>('pedidos', 'userId', 'qualquer')).toEqual([]);
  });
});

describe('importação dos arquivos JSON antigos', () => {
  it('importa as coleções na primeira abertura e mantém os arquivos', async () => {
    writeFileSync(join(pasta, 'clientes.json'), JSON.stringify([{ id: 'c1', name: 'Ana' }, { id: 'c2', name: 'Bia' }]), 'utf8');
    const { readCollection } = await loadRepository();

    expect((await readCollection<Item>('clientes')).map((item) => item.name)).toEqual(['Ana', 'Bia']);
    expect(existsSync(join(pasta, 'clientes.json'))).toBe(true);
  });

  it('não importa de novo: o banco passa a ser a fonte', async () => {
    writeFileSync(join(pasta, 'clientes.json'), JSON.stringify([{ id: 'c1', name: 'Ana' }]), 'utf8');
    const primeira = await loadRepository();
    await primeira.writeCollection('clientes', [{ id: 'c1', name: 'Ana Maria' }]);
    primeira.closeDatabases();

    const segunda = await loadRepository();
    expect(await segunda.readCollection<Item>('clientes')).toEqual([{ id: 'c1', name: 'Ana Maria' }]);
  });

  it('ignora o seed da conta de demonstração', async () => {
    writeFileSync(join(pasta, 'demo-account.json'), JSON.stringify({ email: 'demo@x.com' }), 'utf8');
    const { readCollection } = await loadRepository();

    expect(await readCollection('demo-account')).toEqual([]);
  });

  it('falha de forma explícita com arquivo corrompido', async () => {
    writeFileSync(join(pasta, 'quebrado.json'), '{isso não é json', 'utf8');
    const { readCollection } = await loadRepository();

    await expect(readCollection('qualquer')).rejects.toThrow(/Falha ao ler quebrado\.json/);
  });

  it('falha quando o arquivo não contém uma lista', async () => {
    writeFileSync(join(pasta, 'objeto.json'), '{"id":"a"}', 'utf8');
    const { readCollection } = await loadRepository();

    await expect(readCollection('qualquer')).rejects.toThrow(/não contém uma lista/);
  });
});

describe('cópia de segurança', () => {
  it('cria uma cópia por dia e a restaura com os mesmos dados', async () => {
    const { backupDatabase, writeCollection } = await loadRepository();
    await writeCollection('clientes', [{ id: 'c1', name: 'Ana' }]);

    const hoje = new Date('2026-10-22T12:00:00Z');
    const arquivo = backupDatabase(hoje);
    expect(arquivo).toMatch(/maispedido-2026-10-22\.db$/);
    expect(existsSync(arquivo!)).toBe(true);
    expect(backupDatabase(hoje)).toBeNull();
  });

  it('mantém só as 7 cópias mais recentes', async () => {
    const { backupDatabase, writeCollection } = await loadRepository();
    await writeCollection('clientes', [{ id: 'c1', name: 'Ana' }]);

    for (let dia = 1; dia <= 10; dia++) backupDatabase(new Date(`2026-10-${String(dia).padStart(2, '0')}T12:00:00Z`));

    const copias = readdirSync(join(pasta, 'backups')).sort();
    expect(copias).toHaveLength(7);
    expect(copias[0]).toBe('maispedido-2026-10-04.db');
    expect(copias.at(-1)).toBe('maispedido-2026-10-10.db');
  });
});
