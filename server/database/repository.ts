import type { DatabaseSync as Database } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
  damagedBackup,
  inspectLogicalBackup,
  InvalidBackupError,
  isLogicalBackupFile,
  isSqliteFile,
  LOGICAL_BACKUP_EXTENSION,
  notABackup,
  readLogicalBackup,
  type BackupSummary
} from './logicalBackup';
import { parseRows, serialize, type RecordRow } from './records';

// Carregado em tempo de execução (e não por `import`) porque alguns empacotadores — Vite/Vitest —
// ainda não reconhecem `node:sqlite`. `getBuiltinModule` existe no Node 22.3+ e no Electron 39.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

/**
 * Persistência em SQLite (arquivo único `deliverydq.db`, modo WAL).
 *
 * A API continua a de coleções de documentos — `readCollection`, `writeCollection`,
 * `mutateCollection` — para que as rotas não precisem mudar, mas por baixo cada
 * gravação é uma transação: ou entra inteira ou não entra, mesmo que o processo
 * morra no meio, e dois processos (ex.: app desktop + servidor de teste) não
 * corrompem um ao outro. Os documentos ficam como JSON na tabela `records`, com
 * índices por `id`, `businessId` e `userId` para as buscas mais comuns.
 *
 * Os antigos `data/*.json` são importados automaticamente na primeira abertura e
 * permanecem no disco como cópia; para reimportar, apague `deliverydq.db`.
 *
 * Com DATABASE_URL definida, o servidor usa o Postgres (postgres.ts), com a mesma
 * API e o mesmo comportamento; sem ela, este SQLite. O app desktop é gerado sem
 * ler essa variável (scripts/build-desktop.mjs): no computador da loja é sempre SQLite.
 */

/** Postgres quando DATABASE_URL está definida. Lida a cada chamada, como DELIVERYDQ_DATA_DIR. */
export const usingPostgres = () => Boolean(process.env.DATABASE_URL?.trim());

// Carregado só quando usado: sem DATABASE_URL o módulo do Postgres (e o `pg`) nem é aberto.
let postgresModule: Promise<typeof import('./postgres')> | undefined;
const postgres = () => (postgresModule ??= import('./postgres'));

/**
 * Diretório do banco. `DELIVERYDQ_DATA_DIR` permite apontar para outro lugar
 * (testes, ambientes isolados, app desktop). É lido a cada chamada para que a
 * configuração valha mesmo depois do módulo carregado.
 */
const defaultDataDirectory = path.resolve(process.cwd(), 'data');
const dataDirectory = () => path.resolve(process.env.DELIVERYDQ_DATA_DIR || defaultDataDirectory);

/** Diretório padrão (sem DELIVERYDQ_DATA_DIR), usado por seeds versionados. */
export const defaultDataDirectoryPath = defaultDataDirectory;

/** Diretório em uso, exposto para diagnóstico e testes. */
export const dataDirectoryPath = dataDirectory;

export const DATABASE_FILE = 'deliverydq.db';

/** Arquivos .json do diretório de dados que não são coleções. */
const NON_COLLECTION_FILES = new Set(['demo-account.json']);

/** Campos pelos quais é seguro filtrar no banco (têm índice e não vêm do usuário). */
export type IndexedField = 'businessId' | 'userId' | 'id' | 'accessToken';

type Row = { data: string };

const databases = new Map<string, Database>();

function openDatabase(directory: string): Database {
  const existing = databases.get(directory);
  if (existing) return existing;

  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, DATABASE_FILE));
  // WAL: leituras não travam a escrita. busy_timeout: outro processo gravando faz esperar, não falhar.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (
      collection TEXT NOT NULL,
      position   INTEGER NOT NULL,
      data       TEXT NOT NULL,
      PRIMARY KEY (collection, position)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS records_by_id       ON records (collection, json_extract(data, '$.id'));
    CREATE INDEX IF NOT EXISTS records_by_business ON records (collection, json_extract(data, '$.businessId'));
    CREATE INDEX IF NOT EXISTS records_by_user     ON records (collection, json_extract(data, '$.userId'));
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  try {
    importLegacyJson(db, directory);
    // Sem estatísticas o SQLite prefere varrer a coleção inteira a usar os índices por loja/usuário.
    // Refazer a cada abertura é barato (milissegundos) e acompanha o crescimento dos dados.
    db.exec('ANALYZE');
  } catch (error) {
    // Não deixa a conexão aberta (e o arquivo travado) se a importação falhar.
    db.close();
    throw error;
  }
  databases.set(directory, db);
  return db;
}

/**
 * Fecha as conexões abertas. Necessário em testes (no Windows o arquivo não pode ser apagado aberto)
 * e no encerramento do servidor. O SQLite fecha na hora; a promessa espera o pool do Postgres, se houver.
 */
export async function closeDatabases(): Promise<void> {
  for (const db of databases.values()) {
    try {
      db.close();
    } catch {
      /* já fechado */
    }
  }
  databases.clear();
  if (postgresModule) await (await postgresModule).closePostgres();
}

/**
 * Prepara o banco antes de o servidor aceitar requisições. No Postgres, conecta e
 * cria as tabelas que faltarem (falha aqui com uma mensagem clara se não conseguir);
 * o SQLite continua abrindo no primeiro uso. Devolve a descrição para o log.
 */
export async function prepareDatabase(): Promise<string> {
  if (usingPostgres()) return (await postgres()).preparePostgres();
  return `SQLite em ${path.join(dataDirectory(), DATABASE_FILE)}`;
}

function inTransaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* a transação já foi encerrada */
    }
    throw error;
  }
}

function loadRows(db: Database, name: string): string[] {
  return (db.prepare('SELECT data FROM records WHERE collection = ? ORDER BY position').all(name) as Row[]).map(
    (row) => row.data
  );
}

/**
 * Troca o conteúdo da coleção. Só grava as posições que mudaram, então acrescentar
 * ou editar um item não reescreve a coleção inteira.
 */
function replaceRows(db: Database, name: string, previous: string[], next: string[]) {
  const upsert = db.prepare(
    'INSERT INTO records (collection, position, data) VALUES (?, ?, ?) ON CONFLICT (collection, position) DO UPDATE SET data = excluded.data'
  );
  for (let position = 0; position < next.length; position++) {
    if (previous[position] !== next[position]) upsert.run(name, position, next[position]);
  }
  if (previous.length > next.length)
    db.prepare('DELETE FROM records WHERE collection = ? AND position >= ?').run(name, next.length);
}

/* ---------- importação dos antigos arquivos JSON ---------- */

function importLegacyJson(db: Database, directory: string) {
  const files = readdirSync(directory).filter(
    (file) => file.endsWith('.json') && !file.endsWith('.local.json') && !NON_COLLECTION_FILES.has(file)
  );
  for (const file of files) {
    const name = file.slice(0, -'.json'.length);
    const marker = `imported:${name}`;
    if (db.prepare('SELECT 1 FROM meta WHERE key = ?').get(marker)) continue;

    let items: unknown[];
    try {
      const parsed: unknown = JSON.parse(readFileSync(path.join(directory, file), 'utf8'));
      if (!Array.isArray(parsed)) throw new Error(`A coleção "${name}" não contém uma lista.`);
      items = parsed;
    } catch (error) {
      // Arquivo ilegível falha de forma explícita em vez de virar uma coleção vazia em silêncio.
      throw new Error(`Falha ao ler ${file}: ${(error as Error).message}`);
    }

    const rows = serialize(name, items);
    inTransaction(db, () => {
      // Se a coleção já tem registros (ex.: banco criado por outra via), o JSON antigo não os sobrescreve.
      if (loadRows(db, name).length === 0) replaceRows(db, name, [], rows);
      db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(marker, new Date().toISOString());
    });
  }
}

/* ---------- API de coleções ---------- */

export async function readCollection<T>(name: string): Promise<T[]> {
  if (usingPostgres()) return (await postgres()).readCollection<T>(name);
  const db = openDatabase(dataDirectory());
  return parseRows<T>(name, loadRows(db, name));
}

/** Itens cujo campo indexado vale `value`, sem carregar o resto da coleção. */
export async function readCollectionBy<T>(name: string, field: IndexedField, value: string): Promise<T[]> {
  if (usingPostgres()) return (await postgres()).readCollectionBy<T>(name, field, value);
  const db = openDatabase(dataDirectory());
  // `field` vem de uma lista fixa (IndexedField), nunca do usuário: seguro de interpolar.
  const rows = db
    .prepare(`SELECT data FROM records WHERE collection = ? AND json_extract(data, '$.${field}') = ? ORDER BY position`)
    .all(name, value) as Row[];
  return parseRows<T>(
    name,
    rows.map((row) => row.data)
  );
}

export async function writeCollection<T>(name: string, data: T[]): Promise<void> {
  if (usingPostgres()) return (await postgres()).writeCollection<T>(name, data);
  const db = openDatabase(dataDirectory());
  const next = serialize(name, data);
  inTransaction(db, () => replaceRows(db, name, loadRows(db, name), next));
}

export async function findOne<T extends { id: string }>(name: string, id: string): Promise<T | undefined> {
  if (usingPostgres()) return (await postgres()).findOne<T>(name, id);
  const db = openDatabase(dataDirectory());
  const row = db
    .prepare(
      "SELECT data FROM records WHERE collection = ? AND json_extract(data, '$.id') = ? ORDER BY position LIMIT 1"
    )
    .get(name, id) as Row | undefined;
  return row ? parseRows<T>(name, [row.data])[0] : undefined;
}

/**
 * Lê, altera e grava numa única transação.
 * Ler e gravar em chamadas separadas não basta: duas requisições simultâneas leem
 * o mesmo conteúdo e uma das alterações se perde. Aqui a decisão de "o que gravar"
 * acontece dentro da transação (`BEGIN IMMEDIATE` trava escritores concorrentes,
 * inclusive de outro processo; no Postgres, uma trava consultiva por coleção).
 *
 * `mutate` devolve os itens a gravar e um resultado, ou null para não alterar nada.
 */
export async function mutateCollection<T extends { id: string }, R>(
  name: string,
  mutate: (items: T[]) => { items: T[]; result: R } | null
): Promise<R | null> {
  if (usingPostgres()) return (await postgres()).mutateCollection<T, R>(name, mutate);
  const db = openDatabase(dataDirectory());
  return inTransaction(db, () => {
    const previous = loadRows(db, name);
    const outcome = mutate(parseRows<T>(name, previous));
    if (!outcome) return null;
    replaceRows(db, name, previous, serialize(name, outcome.items));
    return outcome.result;
  });
}

/* ---------- cópia de segurança ---------- */

export const BACKUP_DIRECTORY = 'backups';
const BACKUPS_TO_KEEP = 7;

/** Pasta das cópias de segurança dentro do diretório de dados. */
export const backupDirectoryPath = () => path.join(dataDirectory(), BACKUP_DIRECTORY);

/**
 * Extensão das cópias novas: o próprio arquivo do SQLite (.db) ou, no Postgres,
 * a exportação lógica (.json.gz, veja logicalBackup.ts).
 */
export const backupExtension = () => (usingPostgres() ? LOGICAL_BACKUP_EXTENSION : '.db');

/**
 * Cópia consistente do banco inteiro em `target` (o arquivo não pode existir), mesmo com gravações em andamento.
 * No Postgres é uma exportação lógica: o backup completo do servidor fica com o provedor (pg_dump/backup gerenciado).
 */
export async function snapshotDatabase(target: string): Promise<void> {
  if (usingPostgres()) {
    await (await postgres()).exportDatabase(target);
    return;
  }
  const db = openDatabase(dataDirectory());
  db.prepare('VACUUM INTO ?').run(target);
}

/**
 * Faz uma cópia consistente do banco por dia (`backups/deliverydq-AAAA-MM-DD.db`, ou
 * `.json.gz` no Postgres) e mantém as últimas 7. Devolve o caminho da cópia nova, ou null se hoje já existe.
 */
export async function backupDatabase(now = new Date()): Promise<string | null> {
  const backups = backupDirectoryPath();
  mkdirSync(backups, { recursive: true });

  const day = now.toISOString().slice(0, 10);
  // Uma cópia por dia, em qualquer dos formatos (o servidor pode ter trocado de banco).
  if (
    existsSync(path.join(backups, `deliverydq-${day}.db`)) ||
    existsSync(path.join(backups, `deliverydq-${day}${LOGICAL_BACKUP_EXTENSION}`))
  )
    return null;
  const target = path.join(backups, `deliverydq-${day}${backupExtension()}`);
  await snapshotDatabase(target);

  const old = readdirSync(backups)
    .filter((file) => /^deliverydq-\d{4}-\d{2}-\d{2}\.(db|json\.gz)$/.test(file))
    .sort()
    .reverse()
    .slice(BACKUPS_TO_KEEP);
  old.forEach((file) => rmSync(path.join(backups, file), { force: true }));
  return target;
}

export { InvalidBackupError, type BackupSummary };

/** Confere se o arquivo é uma cópia do Delivery das Quebradas íntegra antes de qualquer restauração. */
export async function inspectBackup(file: string): Promise<BackupSummary> {
  if (usingPostgres()) return (await postgres()).inspectBackupFile(file);
  // A exportação do Postgres (.json.gz) também é aceita: leva os dados de volta para o SQLite.
  if (isLogicalBackupFile(file)) return inspectLogicalBackup(file);
  return inspectSqliteBackup(file);
}

/** Validação de um arquivo .db do Delivery das Quebradas (também usada pela migração para o Postgres). */
export function inspectSqliteBackup(file: string): BackupSummary {
  if (!isSqliteFile(file)) throw notABackup();

  let db: Database;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch {
    throw damagedBackup();
  }
  try {
    // Nomes de tabela fixos, nunca vindos do arquivo.
    const columns = (table: 'records' | 'meta') =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name);
    const records = columns('records');
    if (!['collection', 'position', 'data'].every((name) => records.includes(name)) || !columns('meta').includes('key'))
      throw notABackup();
    const check = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    if (check?.quick_check !== 'ok') throw damagedBackup();
    const totals = db
      .prepare('SELECT COUNT(*) AS records, COUNT(DISTINCT collection) AS collections FROM records')
      .get() as BackupSummary;
    return { records: Number(totals.records), collections: Number(totals.collections) };
  } catch (error) {
    throw error instanceof InvalidBackupError ? error : damagedBackup();
  } finally {
    db.close();
  }
}

/**
 * Substitui todos os dados pelos da cópia `source`, numa única transação: se algo
 * falhar no meio, o banco continua exatamente como estava. Use `inspectBackup` antes.
 */
export async function restoreDatabase(source: string): Promise<void> {
  if (usingPostgres()) {
    await (await postgres()).restoreFromFile(source);
    return;
  }
  if (isLogicalBackupFile(source)) {
    await restoreSqliteFromLogical(source);
    return;
  }
  const db = openDatabase(dataDirectory());
  db.prepare('ATTACH DATABASE ? AS origem').run(source);
  try {
    inTransaction(db, () => {
      db.exec(`
        DELETE FROM records;
        INSERT INTO records (collection, position, data) SELECT collection, position, data FROM origem.records;
        DELETE FROM meta;
        INSERT INTO meta (key, value) SELECT key, value FROM origem.meta;
      `);
    });
  } finally {
    db.exec('DETACH DATABASE origem');
  }
  db.exec('ANALYZE');
}

/**
 * Restaura no SQLite uma exportação .json.gz (feita por um servidor com Postgres).
 * O arquivo é lido e conferido inteiro antes de abrir a transação: com a escrita
 * travada, o SQLite não pode ficar esperando o disco. As anotações (`meta`) ficam como estão.
 */
async function restoreSqliteFromLogical(source: string) {
  const rows: [string, number, string][] = [];
  for await (const row of readLogicalBackup(source)) rows.push([row.collection, row.position, row.data]);
  const db = openDatabase(dataDirectory());
  inTransaction(db, () => {
    db.exec('DELETE FROM records');
    const insert = db.prepare('INSERT INTO records (collection, position, data) VALUES (?, ?, ?)');
    for (const row of rows) insert.run(...row);
  });
  db.exec('ANALYZE');
}

/* ---------- leitura de um arquivo .db avulso (migração para o Postgres) ---------- */

/** Documentos de um arquivo .db do Delivery das Quebradas, em ordem, sem alterá-lo. */
export function* readSqliteRecords(file: string, pageSize = 500): Generator<RecordRow> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    // Uma transação de leitura: todas as páginas vêm do mesmo instante, mesmo com o sistema aberto.
    db.exec('BEGIN');
    const first = db.prepare('SELECT collection, position, data FROM records ORDER BY collection, position LIMIT ?');
    const after = db.prepare(
      'SELECT collection, position, data FROM records WHERE collection > ? OR (collection = ? AND position > ?) ORDER BY collection, position LIMIT ?'
    );
    let last: RecordRow | undefined;
    for (;;) {
      const page = (
        last ? after.all(last.collection, last.collection, last.position, pageSize) : first.all(pageSize)
      ) as RecordRow[];
      for (const row of page) yield { collection: row.collection, position: Number(row.position), data: row.data };
      if (page.length < pageSize) break;
      last = page[page.length - 1];
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

/** Documentos e caracteres por coleção do banco em uso (consulta do painel de administração). */
export async function collectionCounts(): Promise<Record<string, { records: number; characters: number }>> {
  if (usingPostgres()) return (await postgres()).collectionTotals();
  return sqliteCollectionTotals(path.join(dataDirectory(), DATABASE_FILE));
}

/** Documentos e caracteres por coleção de um arquivo .db (para conferir a migração). */
export function sqliteCollectionTotals(file: string): Record<string, { records: number; characters: number }> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db
      .prepare(
        'SELECT collection, COUNT(*) AS records, COALESCE(SUM(LENGTH(data)), 0) AS characters FROM records GROUP BY collection ORDER BY collection'
      )
      .all() as { collection: string; records: number; characters: number }[];
    return Object.fromEntries(
      rows.map((row) => [row.collection, { records: Number(row.records), characters: Number(row.characters) }])
    );
  } finally {
    db.close();
  }
}
