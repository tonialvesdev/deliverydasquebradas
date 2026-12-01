import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closePglite, connectRepositoryToPglite, resetPglite, TEST_DATABASE_URL, testPglite } from './testing';

type Item = { id: string; name: string; businessId?: string };

const originalDataDir = process.env.DELIVERYDQ_DATA_DIR;
const originalDatabaseUrl = process.env.DATABASE_URL;
let pasta: string;
let fechar: (() => Promise<void>) | undefined;

const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Cria um SQLite do Delivery das Quebradas com dados, como o de uma instalação que já está rodando. */
async function sqliteComDados() {
  delete process.env.DATABASE_URL;
  vi.resetModules();
  const repositorio = await import('./repository');
  await repositorio.writeCollection<Item>('users', [{ id: 'u1', name: 'Dona', businessId: 'l1' }]);
  await repositorio.writeCollection<Item>(
    'storefront-orders',
    Array.from({ length: 1100 }, (_, indice) => ({
      id: `p${indice}`,
      name: `Pedido ${indice} 🍕`,
      businessId: indice % 2 ? 'l1' : 'l2'
    }))
  );
  await repositorio.writeCollection<Item>('vazia', []);
  await repositorio.closeDatabases();
  return join(pasta, 'deliverydq.db');
}

async function carregarMigracao() {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  vi.resetModules();
  const repositorio = await import('./repository');
  await connectRepositoryToPglite();
  fechar = repositorio.closeDatabases;
  return { ...repositorio, ...(await import('./migrateToPostgres')) };
}

beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-migracao-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  await resetPglite();
});

afterEach(async () => {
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

describe('migração do SQLite para o Postgres', () => {
  it('copia todas as coleções, confere as contagens e não altera a origem', async () => {
    const origem = await sqliteComDados();
    const antes = hash(origem);
    const arquivosAntes = readdirSync(pasta).sort();
    const { migrateSqliteToPostgres, readCollection, readCollectionBy, findOne } = await carregarMigracao();

    const resultado = await migrateSqliteToPostgres({ source: origem });

    expect(resultado).toMatchObject({ records: 1101, collections: 2 });
    expect(resultado.totals['storefront-orders'].records).toBe(1100);
    const pedidos = await readCollection<Item>('storefront-orders');
    expect(pedidos).toHaveLength(1100);
    expect(pedidos[1099]).toEqual({ id: 'p1099', name: 'Pedido 1099 🍕', businessId: 'l1' });
    expect(await readCollectionBy<Item>('storefront-orders', 'businessId', 'l2')).toHaveLength(550);
    expect((await findOne<Item>('users', 'u1'))?.name).toBe('Dona');
    expect(hash(origem)).toBe(antes);
    // Abrir só para leitura pode deixar os arquivos auxiliares do modo WAL (-shm/-wal), vazios; nada além disso.
    expect(
      readdirSync(pasta)
        .filter((nome) => !/\.db-(shm|wal)$/.test(nome))
        .sort()
    ).toEqual(arquivosAntes);
  });

  it('recusa se o Postgres já tiver dados, a não ser com substituição', async () => {
    const origem = await sqliteComDados();
    const { migrateSqliteToPostgres, MigrationError, readCollection, writeCollection } = await carregarMigracao();
    await writeCollection<Item>('users', [{ id: 'ja-existia', name: 'No Postgres' }]);

    await expect(migrateSqliteToPostgres({ source: origem })).rejects.toThrow(MigrationError);
    await expect(migrateSqliteToPostgres({ source: origem })).rejects.toThrow(/--substituir/);
    expect(await readCollection<Item>('users')).toEqual([{ id: 'ja-existia', name: 'No Postgres' }]);

    await migrateSqliteToPostgres({ source: origem, replace: true });
    expect(await readCollection<Item>('users')).toEqual([{ id: 'u1', name: 'Dona', businessId: 'l1' }]);
  });

  it('recusa origem inexistente ou que não é banco do Delivery das Quebradas', async () => {
    const { InvalidBackupError, migrateSqliteToPostgres, MigrationError } = await carregarMigracao();
    await expect(migrateSqliteToPostgres({ source: join(pasta, 'nao-existe.db') })).rejects.toThrow(MigrationError);

    const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
    const outro = join(pasta, 'outro.db');
    const db = new DatabaseSync(outro);
    db.exec('CREATE TABLE produtos (nome TEXT)');
    db.close();
    await expect(migrateSqliteToPostgres({ source: outro })).rejects.toThrow(InvalidBackupError);
  });
});
