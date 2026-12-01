import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { closePglite, connectRepositoryToPglite, resetPglite, TEST_DATABASE_URL, testPglite } from './testing';

type Item = { id: string; name: string; value?: number; businessId?: string; userId?: string; accessToken?: string };
type Backend = 'sqlite' | 'postgres';

const originalDataDir = process.env.DELIVERYDQ_DATA_DIR;
const originalDatabaseUrl = process.env.DATABASE_URL;
let pasta: string;
let fechar: (() => Promise<void> | void) | undefined;

/**
 * O repositório respeita `DELIVERYDQ_DATA_DIR`, então cada teste roda numa pasta
 * temporária — os dados reais do projeto nunca são tocados. No modo Postgres, o
 * banco é um Postgres em memória (PGlite), zerado antes de cada teste.
 */
async function loadRepository(backend: Backend = 'sqlite') {
  vi.resetModules();
  const modulo = await import('./repository');
  if (backend === 'postgres') await connectRepositoryToPglite();
  fechar = modulo.closeDatabases;
  return modulo;
}

function useBackend(backend: Backend) {
  beforeEach(async () => {
    pasta = mkdtempSync(join(tmpdir(), 'mp-repo-'));
    process.env.DELIVERYDQ_DATA_DIR = pasta;
    if (backend === 'postgres') {
      process.env.DATABASE_URL = TEST_DATABASE_URL;
      await resetPglite();
    } else {
      delete process.env.DATABASE_URL;
    }
  });
}

afterEach(async () => {
  // No Windows o arquivo do banco não pode ser apagado enquanto estiver aberto.
  await fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
  else process.env.DELIVERYDQ_DATA_DIR = originalDataDir;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
});

// Criar o Postgres em memória leva alguns segundos (mais com os testes rodando em paralelo).
vi.setConfig({ testTimeout: 30_000 });
beforeAll(async () => {
  await testPglite();
}, 120_000);
afterAll(() => closePglite(), 60_000);

/* ---------- o mesmo comportamento nos dois bancos ---------- */

describe.each<Backend>(['sqlite', 'postgres'])('repositório (%s)', (backend) => {
  useBackend(backend);
  const load = () => loadRepository(backend);

  it('usa o banco escolhido pela DATABASE_URL', async () => {
    const modulo = await load();
    expect(modulo.usingPostgres()).toBe(backend === 'postgres');
    expect(await modulo.prepareDatabase()).toMatch(
      backend === 'postgres' ? /^Postgres em pglite-em-memoria:5432\/deliverydq$/ : /^SQLite em .*deliverydq\.db$/
    );
    await modulo.readCollection('qualquer');
    // No Postgres, nenhum arquivo de banco é criado na pasta de dados.
    expect(readdirSync(pasta).includes('deliverydq.db')).toBe(backend === 'sqlite');
  });

  it('devolve lista vazia para coleção inexistente', async () => {
    const { readCollection } = await load();
    expect(await readCollection('inexistente')).toEqual([]);
  });

  it('grava e lê de volta o conteúdo, na mesma ordem', async () => {
    const { readCollection, writeCollection } = await load();
    const itens: Item[] = [
      { id: 'b', name: 'Segundo' },
      { id: 'a', name: 'Primeiro' },
      { id: 'c', name: 'Terceiro' }
    ];

    await writeCollection('coisa', itens);

    expect(await readCollection<Item>('coisa')).toEqual(itens);
  });

  it('devolve o documento exatamente como foi gravado (ordem das chaves e caracteres especiais)', async () => {
    const { readCollection, writeCollection } = await load();
    const item = {
      zeta: 1,
      id: 'x',
      alfa: 'ação 🍕 "aspas" \\ barra',
      nulo: '\u0000',
      decimal: 0.1 + 0.2,
      negativo: -0,
      lista: [3, 1, 2],
      vazio: {}
    };

    await writeCollection('exato', [item]);

    const [lido] = await readCollection<typeof item>('exato');
    expect(JSON.stringify(lido)).toBe(JSON.stringify(item));
    expect(Object.keys(lido)).toEqual(Object.keys(item));
  });

  it('regravar com menos itens remove os que sobraram', async () => {
    const { readCollection, writeCollection } = await load();
    await writeCollection('lista', [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' }
    ]);
    await writeCollection('lista', [{ id: 'a', name: 'A2' }]);

    expect(await readCollection<Item>('lista')).toEqual([{ id: 'a', name: 'A2' }]);
  });

  it('grava coleções grandes (vários lotes) e depois só o que mudou', async () => {
    const { readCollection, readCollectionBy, writeCollection } = await load();
    const itens: Item[] = Array.from({ length: 1234 }, (_, indice) => ({
      id: `p${indice}`,
      name: `Pedido ${indice}`,
      businessId: indice % 3 ? 'l1' : 'l2'
    }));
    await writeCollection('pedidos', itens);

    const alterados = itens.map((item, indice) =>
      indice === 700 ? { ...item, name: 'Alterado', businessId: 'l3' } : item
    );
    alterados.splice(10, 1);
    await writeCollection('pedidos', alterados);

    expect(await readCollection<Item>('pedidos')).toEqual(alterados);
    expect((await readCollectionBy<Item>('pedidos', 'businessId', 'l3')).map((item) => item.name)).toEqual([
      'Alterado'
    ]);
    expect(await readCollectionBy<Item>('pedidos', 'businessId', 'l2')).toHaveLength(
      alterados.filter((item) => item.businessId === 'l2').length
    );
  });

  it('mantém coleções separadas entre si', async () => {
    const { readCollection, writeCollection } = await load();
    await writeCollection('um', [{ id: 'x', name: 'Um' }]);
    await writeCollection('dois', [{ id: 'x', name: 'Dois' }]);

    expect((await readCollection<Item>('um'))[0].name).toBe('Um');
    expect((await readCollection<Item>('dois'))[0].name).toBe('Dois');
  });

  it('aceita ids repetidos na mesma coleção (ex.: produtos de lojas diferentes)', async () => {
    const { readCollection, writeCollection } = await load();
    const itens: Item[] = [
      { id: 'pizza', name: 'Loja 1', businessId: 'l1' },
      { id: 'pizza', name: 'Loja 2', businessId: 'l2' }
    ];
    await writeCollection('produtos', itens);

    expect(await readCollection<Item>('produtos')).toEqual(itens);
  });

  it('mantém os dados íntegros se a gravação falhar', async () => {
    const { readCollection, writeCollection } = await load();
    const bom: Item[] = [{ id: 'a', name: 'Bom' }];
    await writeCollection('parcial', bom);

    // Valor que JSON.stringify não consegue representar.
    const circular: Record<string, unknown> = { id: 'b', name: 'Ruim' };
    circular.self = circular;

    await expect(
      writeCollection('parcial', [{ id: 'a', name: 'Alterado' }, circular as unknown as Item])
    ).rejects.toThrow(/Falha ao gravar parcial/);
    expect(await readCollection<Item>('parcial')).toEqual(bom);
  });

  it('desfaz a mutação inteira se ela lançar um erro', async () => {
    const { mutateCollection, readCollection, writeCollection } = await load();
    await writeCollection('atomica', [{ id: 'a', name: 'Original' }]);

    await expect(
      mutateCollection<Item, undefined>('atomica', () => {
        throw new Error('falha no meio');
      })
    ).rejects.toThrow('falha no meio');
    expect(await readCollection<Item>('atomica')).toEqual([{ id: 'a', name: 'Original' }]);
    // A conexão continua utilizável depois do erro.
    expect(await mutateCollection<Item, number>('atomica', (itens) => ({ items: itens, result: itens.length }))).toBe(
      1
    );
  });

  it('não perde alterações em gravações simultâneas na mesma coleção', async () => {
    const { mutateCollection, readCollection } = await load();
    await mutateCollection<Item, undefined>('contas', () => ({
      items: [{ id: 'base', name: 'Base', value: 0 }],
      result: undefined
    }));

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

  it('acrescenta itens em paralelo, começando de uma coleção vazia, sem perder nenhum', async () => {
    const { mutateCollection, readCollection, writeCollection } = await load();
    // Coleção vazia é o caso que um SELECT … FOR UPDATE não protegeria.
    await Promise.all([
      ...Array.from({ length: 20 }, (_, indice) =>
        mutateCollection<Item, number>('fila', (itens) => ({
          items: [...itens, { id: `n${indice}`, name: 'Novo' }],
          result: itens.length + 1
        }))
      ),
      ...Array.from({ length: 5 }, (_, indice) => writeCollection('outra', [{ id: `o${indice}`, name: 'Outra' }]))
    ]);

    expect((await readCollection<Item>('fila')).map((item) => item.id).sort()).toEqual(
      Array.from({ length: 20 }, (_, indice) => `n${indice}`).sort()
    );
    expect(await readCollection<Item>('outra')).toHaveLength(1);
  });

  it('mutateCollection devolve null e não grava quando a mutação desiste', async () => {
    const { mutateCollection, readCollection } = await load();
    const inicial: Item[] = [{ id: 'a', name: 'A' }];
    await mutateCollection<Item, undefined>('lista', () => ({ items: inicial, result: undefined }));

    const resultado = await mutateCollection<Item, string>('lista', () => null);

    expect(resultado).toBeNull();
    expect(await readCollection<Item>('lista')).toEqual(inicial);
  });

  it('devolve o resultado da mutação e persiste a alteração', async () => {
    const { mutateCollection, readCollection } = await load();
    const nome = await mutateCollection<Item, string>('nomes', (itens) => {
      const novo = { id: 'x', name: 'Xavier' };
      return { items: [...itens, novo], result: novo.name };
    });

    expect(nome).toBe('Xavier');
    expect((await readCollection<Item>('nomes')).map((item) => item.name)).toEqual(['Xavier']);
  });

  it('encontra um item pelo id (o primeiro, se houver repetido)', async () => {
    const { findOne, writeCollection } = await load();
    await writeCollection('buscavel', [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'b', name: 'B2' }
    ]);

    expect((await findOne<Item>('buscavel', 'b'))?.name).toBe('B');
    expect(await findOne<Item>('buscavel', 'z')).toBeUndefined();
    expect(await findOne<Item>('outra-colecao', 'a')).toBeUndefined();
  });

  it('filtra pelos campos indexados', async () => {
    const { readCollectionBy, writeCollection } = await load();
    await writeCollection('pedidos', [
      { id: '1', name: 'A', businessId: 'l1', userId: 'u1' },
      { id: '2', name: 'B', businessId: 'l2', accessToken: 'tok-2' },
      { id: '3', name: 'C', businessId: 'l1' },
      // Só texto conta: número com o mesmo "valor" não é encontrado (igual ao json_extract do SQLite).
      { id: '4', name: 'D', businessId: 1 as unknown as string }
    ]);

    expect((await readCollectionBy<Item>('pedidos', 'businessId', 'l1')).map((item) => item.id)).toEqual(['1', '3']);
    expect((await readCollectionBy<Item>('pedidos', 'userId', 'u1')).map((item) => item.id)).toEqual(['1']);
    expect((await readCollectionBy<Item>('pedidos', 'accessToken', 'tok-2')).map((item) => item.id)).toEqual(['2']);
    expect((await readCollectionBy<Item>('pedidos', 'id', '3')).map((item) => item.name)).toEqual(['C']);
    expect(await readCollectionBy<Item>('pedidos', 'businessId', '1')).toEqual([]);
    expect(await readCollectionBy<Item>('pedidos', 'userId', 'qualquer')).toEqual([]);
  });

  it('atualiza o índice quando o campo muda ou o item sai', async () => {
    const { readCollectionBy, writeCollection } = await load();
    await writeCollection('usuarios', [
      { id: 'u1', name: 'Ana', businessId: 'l1' },
      { id: 'u2', name: 'Bia', businessId: 'l1' }
    ]);
    await writeCollection('usuarios', [{ id: 'u2', name: 'Bia', businessId: 'l2' }]);

    expect(await readCollectionBy<Item>('usuarios', 'businessId', 'l1')).toEqual([]);
    expect((await readCollectionBy<Item>('usuarios', 'businessId', 'l2')).map((item) => item.id)).toEqual(['u2']);
    expect(await readCollectionBy<Item>('usuarios', 'id', 'u1')).toEqual([]);
  });

  it('cria uma cópia por dia e não repete no mesmo dia', async () => {
    const { backupDatabase, writeCollection } = await load();
    await writeCollection('clientes', [{ id: 'c1', name: 'Ana' }]);

    const hoje = new Date('2026-10-22T12:00:00Z');
    const arquivo = await backupDatabase(hoje);
    expect(arquivo).toMatch(backend === 'postgres' ? /deliverydq-2026-10-22\.json\.gz$/ : /deliverydq-2026-10-22\.db$/);
    expect(existsSync(arquivo!)).toBe(true);
    expect(await backupDatabase(hoje)).toBeNull();
  });

  it('mantém só as 7 cópias diárias mais recentes', async () => {
    const { backupDatabase, backupExtension, writeCollection } = await load();
    await writeCollection('clientes', [{ id: 'c1', name: 'Ana' }]);

    for (let dia = 1; dia <= 10; dia++)
      await backupDatabase(new Date(`2026-10-${String(dia).padStart(2, '0')}T12:00:00Z`));

    const copias = readdirSync(join(pasta, 'backups')).sort();
    expect(copias).toHaveLength(7);
    expect(copias[0]).toBe(`deliverydq-2026-10-04${backupExtension()}`);
    expect(copias.at(-1)).toBe(`deliverydq-2026-10-10${backupExtension()}`);
  });

  it('copia e restaura o banco inteiro, conferindo a cópia antes', async () => {
    const { inspectBackup, readCollection, readCollectionBy, restoreDatabase, snapshotDatabase, writeCollection } =
      await load();
    await writeCollection<Item>('clientes', [
      { id: 'c1', name: 'Ana', businessId: 'l1' },
      { id: 'c2', name: 'Bia', businessId: 'l1' }
    ]);
    await writeCollection<Item>('pedidos', [{ id: 'p1', name: 'Pizza', businessId: 'l1' }]);
    const arquivo = join(pasta, `copia${backend === 'postgres' ? '.json.gz' : '.db'}`);
    await snapshotDatabase(arquivo);
    // O arquivo de destino não pode existir: nada é sobrescrito.
    await expect(snapshotDatabase(arquivo)).rejects.toThrow();

    await writeCollection<Item>('clientes', [{ id: 'c9', name: 'Outro' }]);
    await writeCollection<Item>('novidade', [{ id: 'n1', name: 'Novo' }]);

    expect(await inspectBackup(arquivo)).toEqual({ records: 3, collections: 2 });
    await restoreDatabase(arquivo);

    expect((await readCollection<Item>('clientes')).map((item) => item.id)).toEqual(['c1', 'c2']);
    expect(await readCollection('novidade')).toEqual([]);
    expect(await readCollectionBy<Item>('pedidos', 'businessId', 'l1')).toEqual([
      { id: 'p1', name: 'Pizza', businessId: 'l1' }
    ]);
  });

  it('recusa arquivo que não é cópia do Delivery das Quebradas', async () => {
    const { InvalidBackupError, inspectBackup } = await load();
    const falso = join(pasta, 'planilha.db');
    writeFileSync(falso, 'isto não é um banco');
    const outroGzip = join(pasta, 'outro.json.gz');
    writeFileSync(outroGzip, gzipSync('{"qualquer":"coisa"}\n'));

    await expect(inspectBackup(falso)).rejects.toThrow(InvalidBackupError);
    await expect(inspectBackup(outroGzip)).rejects.toThrow('não é uma cópia de segurança do Delivery das Quebradas');
  });
});

/* ---------- só do SQLite ---------- */

describe('importação dos arquivos JSON antigos (SQLite)', () => {
  useBackend('sqlite');

  it('importa as coleções na primeira abertura e mantém os arquivos', async () => {
    writeFileSync(
      join(pasta, 'clientes.json'),
      JSON.stringify([
        { id: 'c1', name: 'Ana' },
        { id: 'c2', name: 'Bia' }
      ]),
      'utf8'
    );
    const { readCollection } = await loadRepository();

    expect((await readCollection<Item>('clientes')).map((item) => item.name)).toEqual(['Ana', 'Bia']);
    expect(existsSync(join(pasta, 'clientes.json'))).toBe(true);
  });

  it('não importa de novo: o banco passa a ser a fonte', async () => {
    writeFileSync(join(pasta, 'clientes.json'), JSON.stringify([{ id: 'c1', name: 'Ana' }]), 'utf8');
    const primeira = await loadRepository();
    await primeira.writeCollection('clientes', [{ id: 'c1', name: 'Ana Maria' }]);
    await primeira.closeDatabases();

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

/* ---------- formato lógico (.json.gz) ---------- */

describe('exportação lógica (.json.gz)', () => {
  useBackend('postgres');

  async function exportar() {
    const modulo = await loadRepository('postgres');
    await modulo.writeCollection<Item>('clientes', [
      { id: 'c1', name: 'Ana' },
      { id: 'c2', name: 'Bia' }
    ]);
    await modulo.writeCollection<Item>('pedidos', [{ id: 'p1', name: 'Pizza' }]);
    const arquivo = join(pasta, 'copia.json.gz');
    await modulo.snapshotDatabase(arquivo);
    return { ...modulo, arquivo, linhas: gunzipSync(readFileSync(arquivo)).toString('utf8').trimEnd().split('\n') };
  }

  it('é um JSON por linha, com cabeçalho e conferência no fim', async () => {
    const { linhas } = await exportar();
    expect(JSON.parse(linhas[0])).toMatchObject({ formato: 'deliverydq-exportacao', versao: 1, origem: 'postgres' });
    expect(linhas.slice(1, -1).map((linha) => JSON.parse(linha))).toEqual([
      { c: 'clientes', p: 0, d: { id: 'c1', name: 'Ana' } },
      { c: 'clientes', p: 1, d: { id: 'c2', name: 'Bia' } },
      { c: 'pedidos', p: 0, d: { id: 'p1', name: 'Pizza' } }
    ]);
    expect(JSON.parse(linhas.at(-1)!)).toEqual({ fim: true, registros: 3, colecoes: 2 });
  });

  it('recusa arquivo cortado ou adulterado sem mexer nos dados', async () => {
    const { arquivo, InvalidBackupError, inspectBackup, linhas, readCollection, restoreDatabase } = await exportar();
    const cortado = join(pasta, 'cortado.json.gz');
    writeFileSync(cortado, gzipSync(`${linhas.slice(0, -1).join('\n')}\n`));
    const foraDeOrdem = join(pasta, 'fora-de-ordem.json.gz');
    writeFileSync(foraDeOrdem, gzipSync(`${[linhas[0], linhas[2], linhas[1], ...linhas.slice(3)].join('\n')}\n`));
    const gzipQuebrado = join(pasta, 'quebrado.json.gz');
    writeFileSync(gzipQuebrado, readFileSync(arquivo).subarray(0, 30));

    for (const ruim of [cortado, foraDeOrdem, gzipQuebrado]) {
      await expect(inspectBackup(ruim)).rejects.toThrow(InvalidBackupError);
      // Mesmo sem conferir antes, a restauração desfaz tudo ao achar o problema.
      await expect(restoreDatabase(ruim)).rejects.toThrow(InvalidBackupError);
    }
    expect(await readCollection('clientes')).toHaveLength(2);
  });

  it('recusa cópia de uma versão mais nova do formato', async () => {
    const { InvalidBackupError, inspectBackup, linhas } = await exportar();
    const futuro = join(pasta, 'futuro.json.gz');
    writeFileSync(
      futuro,
      gzipSync(`${[JSON.stringify({ formato: 'deliverydq-exportacao', versao: 99 }), ...linhas.slice(1)].join('\n')}\n`)
    );
    await expect(inspectBackup(futuro)).rejects.toThrow(InvalidBackupError);
    await expect(inspectBackup(futuro)).rejects.toThrow(/versão mais nova/);
  });

  it('no Postgres, um arquivo .db do SQLite é recusado com a orientação de migrar', async () => {
    const modulo = await loadRepository('sqlite');
    delete process.env.DATABASE_URL;
    await modulo.writeCollection('clientes', [{ id: 'c1' }]);
    const arquivoDb = join(pasta, 'sqlite.db');
    await modulo.snapshotDatabase(arquivoDb);

    process.env.DATABASE_URL = TEST_DATABASE_URL;
    await connectRepositoryToPglite();
    await expect(modulo.inspectBackup(arquivoDb)).rejects.toThrow(/db:migrar-postgres/);
  });

  it('a exportação do Postgres restaura também no SQLite (caminho de volta)', async () => {
    const { arquivo, inspectBackup, readCollection, readCollectionBy, restoreDatabase, writeCollection } =
      await exportar();
    delete process.env.DATABASE_URL;
    await writeCollection('clientes', [{ id: 'local', name: 'Só no SQLite' }]);

    expect(await inspectBackup(arquivo)).toEqual({ records: 3, collections: 2 });
    await restoreDatabase(arquivo);

    expect((await readCollection<Item>('clientes')).map((item) => item.id)).toEqual(['c1', 'c2']);
    expect((await readCollectionBy<Item>('pedidos', 'id', 'p1'))[0].name).toBe('Pizza');
    expect(readdirSync(pasta)).toContain('deliverydq.db');
  });
});

/* ---------- só do Postgres ---------- */

describe('esquema do Postgres', () => {
  useBackend('postgres');

  it('cria as tabelas e índices uma vez; abrir de novo não muda nada', async () => {
    const primeira = await loadRepository('postgres');
    await primeira.writeCollection('clientes', [{ id: 'c1' }]);
    await primeira.closeDatabases();

    const segunda = await loadRepository('postgres');
    await segunda.prepareDatabase();
    expect(await segunda.readCollection('clientes')).toEqual([{ id: 'c1' }]);

    const db = await testPglite();
    const indices = await db.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE tablename = 'deliverydq_records' ORDER BY indexname"
    );
    expect(indices.rows.map((row) => row.indexname)).toEqual([
      'deliverydq_records_by_business',
      'deliverydq_records_by_id',
      'deliverydq_records_by_token',
      'deliverydq_records_by_user',
      'deliverydq_records_pkey'
    ]);
    const versao = await db.query<{ value: string }>(
      "SELECT value FROM deliverydq_meta WHERE key = 'versao-do-esquema'"
    );
    expect(versao.rows).toEqual([{ value: '1' }]);
  });

  it('recusa um banco criado por uma versão mais nova', async () => {
    const primeira = await loadRepository('postgres');
    await primeira.prepareDatabase();
    await primeira.closeDatabases();
    await (await testPglite()).exec("UPDATE deliverydq_meta SET value = '99' WHERE key = 'versao-do-esquema'");

    const segunda = await loadRepository('postgres');
    await expect(segunda.prepareDatabase()).rejects.toThrow(/versão mais nova do Delivery das Quebradas/);
  });

  it('explica a falha de conexão e tenta de novo na próxima chamada', async () => {
    const modulo = await loadRepository('postgres');
    const postgres = await import('./postgres');
    const { default: pg } = await import('pg');
    let tentativas = 0;
    // Porta 1: nada escuta ali, a conexão é recusada de verdade.
    postgres.setPoolFactory(() => {
      tentativas++;
      return new pg.Pool({ host: '127.0.0.1', port: 1, user: 'x', database: 'x', connectionTimeoutMillis: 5_000 });
    });

    await expect(modulo.prepareDatabase()).rejects.toThrow(
      'Não foi possível usar o banco Postgres em pglite-em-memoria:5432/deliverydq: a conexão foi recusada'
    );
    await expect(modulo.readCollection('x')).rejects.toThrow(/conexão foi recusada/);
    expect(tentativas).toBe(2);
  });

  it('mutação e restauração pegam as travas por transação, na ordem certa', async () => {
    // O PGlite atende uma conexão só, então a disputa real entre conexões não acontece aqui:
    // o teste confere o protocolo que garante a seção crítica num Postgres de verdade.
    const modulo = await loadRepository('postgres');
    const postgres = await import('./postgres');
    const { default: pg } = await import('pg');
    const { createPgConfig } = await import('@electric-sql/pglite/node-postgres');
    const db = await testPglite();
    const comandos: string[] = [];
    postgres.setPoolFactory(() => {
      const pool = new pg.Pool({ ...createPgConfig(db), idleTimeoutMillis: 0 });
      pool.on('connect', (client) => {
        const original = client.query.bind(client) as (...args: unknown[]) => unknown;
        (client as unknown as { query: (...args: unknown[]) => unknown }).query = (...args: unknown[]) => {
          if (typeof args[0] === 'string') comandos.push(args[0].replace(/\s+/g, ' ').trim());
          return original(...args);
        };
      });
      return pool;
    });
    await modulo.prepareDatabase();

    comandos.length = 0;
    await modulo.mutateCollection<Item, undefined>('contas', (itens) => ({
      items: [...itens, { id: 'a', name: 'A' }],
      result: undefined
    }));
    expect(comandos).toEqual([
      "BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '30s'",
      'SELECT pg_advisory_xact_lock_shared($1, $2)',
      'SELECT pg_advisory_xact_lock($1, hashtext($2))',
      expect.stringMatching(/^SELECT data FROM deliverydq_records WHERE collection = \$1 ORDER BY position$/),
      expect.stringMatching(/^INSERT INTO deliverydq_records .* ON CONFLICT \(collection, position\) DO UPDATE/),
      'COMMIT'
    ]);

    const arquivo = join(pasta, 'copia.json.gz');
    await modulo.snapshotDatabase(arquivo);
    comandos.length = 0;
    await modulo.restoreDatabase(arquivo);
    expect(comandos.slice(0, 3)).toEqual([
      "BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '30s'",
      'SELECT pg_advisory_xact_lock($1, $2)',
      'DELETE FROM deliverydq_records'
    ]);
    expect(comandos.at(-1)).toBe('COMMIT');
  });

  it('erro de configuração aparece como está, sem virar "falha de conexão"', async () => {
    process.env.DATABASE_POOL_SIZE = 'muitos';
    try {
      vi.resetModules();
      const modulo = await import('./repository');
      fechar = modulo.closeDatabases;
      await expect(modulo.prepareDatabase()).rejects.toThrow(/^DATABASE_POOL_SIZE deve ser/);
    } finally {
      delete process.env.DATABASE_POOL_SIZE;
    }
  });

  it('lê a configuração do pool e do SSL do ambiente', async () => {
    const { poolConfigFromEnv } = await import('./postgres');
    const base = { DATABASE_URL: 'postgres://u:p@banco.exemplo.com:6543/mp' };
    expect(poolConfigFromEnv(base)).toMatchObject({ connectionString: base.DATABASE_URL, max: 10, ssl: undefined });
    expect(poolConfigFromEnv({ ...base, DATABASE_POOL_SIZE: '25', DATABASE_SSL: 'on' })).toMatchObject({
      max: 25,
      ssl: { rejectUnauthorized: true }
    });
    expect(poolConfigFromEnv({ ...base, DATABASE_SSL: 'no-verify' }).ssl).toEqual({ rejectUnauthorized: false });
    expect(poolConfigFromEnv({ ...base, DATABASE_SSL: 'off' }).ssl).toBe(false);
    expect(() => poolConfigFromEnv({ ...base, DATABASE_POOL_SIZE: '0' })).toThrow(/DATABASE_POOL_SIZE/);
    expect(() => poolConfigFromEnv({ ...base, DATABASE_SSL: 'talvez' })).toThrow(/DATABASE_SSL/);
  });
});
