import { readFileSync } from 'node:fs';
import pg from 'pg';
import type { Pool, PoolClient, PoolConfig } from 'pg';
import type { IndexedField } from './repository';
import { parseRows, serialize, type RecordRow } from './records';
import {
  InvalidBackupError,
  inspectLogicalBackup,
  isLogicalBackupFile,
  isSqliteFile,
  notABackup,
  readLogicalBackup,
  writeLogicalBackup,
  type BackupSummary
} from './logicalBackup';

/**
 * Persistência em Postgres, usada pelo servidor quando DATABASE_URL está definida.
 * A API e o comportamento são os mesmos do SQLite (repository.ts): coleções de
 * documentos JSON, cada gravação numa transação e `mutateCollection` como seção
 * crítica por coleção.
 *
 * Esquema: uma tabela só (`deliverydq_records`), com uma linha por documento —
 * coleção, posição na lista, o texto JSON exato e colunas com os campos indexados
 * (`id`, `businessId`, `userId`, `accessToken`). Uma tabela por coleção exigiria
 * criar tabelas em tempo de execução a cada coleção nova; com uma só, a migração é
 * fixa e coleções novas simplesmente aparecem.
 *
 * O documento fica como `text`, e não `jsonb`, de propósito: o `jsonb` reordena as
 * chaves (o que faria cada gravação parecer uma alteração em todos os itens) e
 * recusa alguns textos que o JSON aceita (ex.: "\u0000"). Para consultas manuais,
 * `data::jsonb` funciona normalmente.
 *
 * Travas: cada gravação abre uma transação READ COMMITTED e pega duas travas
 * consultivas (`pg_advisory_xact_lock`), liberadas sozinhas no COMMIT/ROLLBACK,
 * mesmo se a conexão cair:
 * - a da coleção, exclusiva: duas mutações da mesma coleção (de qualquer processo
 *   ou servidor) acontecem uma depois da outra, e a segunda lê o que a primeira gravou;
 * - a do banco inteiro, compartilhada: a restauração pega esta em modo exclusivo e
 *   espera as mutações em andamento terminarem.
 * `SELECT … FOR UPDATE` não serviria: trava só linhas que já existem, e duas
 * requisições acrescentando o primeiro item de uma coleção vazia passariam juntas.
 * As travas são por transação, então funcionam também atrás de PgBouncer/pooler em
 * modo "transaction".
 */

export const RECORDS_TABLE = 'deliverydq_records';
export const META_TABLE = 'deliverydq_meta';
const SCHEMA_VERSION = 1;

// Chaves das travas consultivas (pares de inteiros, só do Delivery das Quebradas).
const LOCK_DATABASE = 0x4d50;
const LOCK_COLLECTION = 0x4d51;
const KEY_ALL_DATA = 0;
const KEY_SCHEMA = 1;
/** Quanto uma gravação espera outra antes de desistir com erro (equivale ao busy_timeout do SQLite). */
const LOCK_TIMEOUT = '30s';

const COLUMNS: Record<IndexedField, string> = {
  id: 'item_id',
  businessId: 'business_id',
  userId: 'user_id',
  accessToken: 'access_token'
};

/** Lotes de gravação: poucas idas ao banco sem montar uma consulta gigante. */
const BATCH_ROWS = 500;
const BATCH_CHARACTERS = 8 * 1024 * 1024;
/** Documentos por leitura ao exportar (alguns têm fotos em data URL). */
const EXPORT_PAGE = 100;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS ${RECORDS_TABLE} (
    collection   text    NOT NULL,
    position     integer NOT NULL,
    data         text    NOT NULL,
    item_id      text,
    business_id  text,
    user_id      text,
    access_token text,
    PRIMARY KEY (collection, position)
  );
  CREATE INDEX IF NOT EXISTS ${RECORDS_TABLE}_by_id       ON ${RECORDS_TABLE} (collection, item_id, position);
  CREATE INDEX IF NOT EXISTS ${RECORDS_TABLE}_by_business ON ${RECORDS_TABLE} (collection, business_id, position);
  CREATE INDEX IF NOT EXISTS ${RECORDS_TABLE}_by_user     ON ${RECORDS_TABLE} (collection, user_id, position);
  CREATE INDEX IF NOT EXISTS ${RECORDS_TABLE}_by_token    ON ${RECORDS_TABLE} (collection, access_token) WHERE access_token IS NOT NULL;
  CREATE TABLE IF NOT EXISTS ${META_TABLE} (key text PRIMARY KEY, value text NOT NULL);
`;

/* ---------- configuração e conexão ---------- */

const FALSE_VALUES = ['0', 'false', 'off', 'disable', 'nao', 'não'];
const TRUE_VALUES = ['1', 'true', 'on', 'require', 'verify-full', 'sim'];

function sslFromEnv(env: NodeJS.ProcessEnv): PoolConfig['ssl'] {
  const mode = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  const caFile = env.DATABASE_SSL_CA?.trim();
  let ca: string | undefined;
  if (caFile) {
    try {
      ca = readFileSync(caFile, 'utf8');
    } catch (error) {
      throw new Error(`Não foi possível ler DATABASE_SSL_CA (${caFile}): ${(error as Error).message}`);
    }
  }
  if (!mode) return ca ? { ca } : undefined;
  if (FALSE_VALUES.includes(mode)) return false;
  if (mode === 'no-verify') return { rejectUnauthorized: false };
  if (TRUE_VALUES.includes(mode)) return { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
  throw new Error(`DATABASE_SSL inválido ("${env.DATABASE_SSL}"). Use on, off ou no-verify.`);
}

/**
 * Configuração do pool a partir do ambiente:
 * - DATABASE_URL: postgres://usuario:senha@servidor:5432/banco
 * - DATABASE_POOL_SIZE: conexões simultâneas por processo (padrão 10)
 * - DATABASE_SSL: on | off | no-verify; vale só se a DATABASE_URL não tiver `sslmode`
 * - DATABASE_SSL_CA: arquivo .pem da autoridade certificadora do provedor (opcional)
 */
export function poolConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const connectionString = env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('DATABASE_URL não definida.');
  const size = env.DATABASE_POOL_SIZE?.trim();
  const max = size ? Number(size) : 10;
  if (!Number.isInteger(max) || max < 1 || max > 1000)
    throw new Error('DATABASE_POOL_SIZE deve ser um número inteiro de 1 a 1000.');
  return {
    connectionString,
    max,
    ssl: sslFromEnv(env),
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: 'deliverydq'
  };
}

/** Servidor e banco da DATABASE_URL, sem usuário nem senha (para mensagens e logs). */
export function describeDatabaseUrl(url = process.env.DATABASE_URL ?? ''): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.hostname || 'localhost'}:${parsed.port || '5432'}${parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '/'}`;
  } catch {
    return 'endereço da DATABASE_URL';
  }
}

let createPool: () => Pool = () => new pg.Pool(poolConfigFromEnv());
let ready: Promise<Pool> | undefined;

/** Troca a forma de criar o pool. Usado pelos testes, que rodam num Postgres em memória (PGlite). */
export function setPoolFactory(factory: () => Pool) {
  createPool = factory;
}

/** Erros que vêm do servidor (com código SQLSTATE) deixam a conexão utilizável; os outros, não. */
const isServerError = (error: unknown) => /^[0-9A-Z]{5}$/.test(String((error as { code?: unknown })?.code ?? ''));

/** Traduz falhas de conexão comuns em instruções para quem está instalando. */
function connectionError(error: unknown): Error {
  const { code, message = '' } = error as { code?: string; message?: string };
  const reasons: Record<string, string> = {
    ECONNREFUSED: 'a conexão foi recusada. O Postgres está no ar e a porta está certa?',
    ENOTFOUND: 'o endereço do servidor não foi encontrado. Confira o nome do servidor na DATABASE_URL.',
    EAI_AGAIN: 'o endereço do servidor não foi encontrado. Confira o nome do servidor na DATABASE_URL.',
    ETIMEDOUT: 'o servidor não respondeu a tempo.',
    '28P01': 'usuário ou senha incorretos.',
    '28000':
      'acesso recusado pelo servidor. Confira usuário, senha e as regras de acesso (pg_hba.conf / lista de IPs liberados).',
    '3D000': 'o banco de dados não existe. Crie-o antes (CREATE DATABASE).',
    '42501': 'o usuário não tem permissão para criar as tabelas do Delivery das Quebradas.'
  };
  let reason = reasons[code ?? ''];
  if (!reason && /timeout/i.test(message)) reason = 'o servidor não respondeu a tempo.';
  if (!reason && /certificate|self[- ]signed|ssl|tls/i.test(message))
    reason = `falha no SSL (${message}). Confira DATABASE_SSL e DATABASE_SSL_CA.`;
  return new Error(`Não foi possível usar o banco Postgres em ${describeDatabaseUrl()}: ${reason ?? message}`, {
    cause: error
  });
}

/** Abre uma transação, roda `work` e confirma; em qualquer erro, desfaz tudo. */
async function transaction<T>(pool: Pool, begin: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(begin);
  } catch (error) {
    client.release(isServerError(error) ? undefined : (error as Error));
    throw error;
  }
  try {
    const result = await work(client);
    await client.query('COMMIT');
    client.release();
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
      client.release();
    } catch (rollbackError) {
      // A conexão ficou num estado desconhecido: o pool descarta e abre outra.
      client.release(rollbackError as Error);
    }
    throw error;
  }
}

/** Cria as tabelas e índices que faltarem. Idempotente; a trava evita dois servidores migrando juntos. */
async function migrate(pool: Pool) {
  await transaction(pool, 'BEGIN', async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK_DATABASE, KEY_SCHEMA]);
    await client.query(SCHEMA);
    const { rows } = await client.query<{ value: string }>(
      `SELECT value FROM ${META_TABLE} WHERE key = 'versao-do-esquema'`
    );
    const version = rows[0] ? Number(rows[0].value) : 0;
    if (version > SCHEMA_VERSION)
      throw new Error('as tabelas foram criadas por uma versão mais nova do Delivery das Quebradas. Atualize o sistema.');
    if (version < SCHEMA_VERSION) {
      await client.query(
        `INSERT INTO ${META_TABLE} (key, value) VALUES ('versao-do-esquema', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [String(SCHEMA_VERSION)]
      );
    }
  });
}

/** Pool pronto para uso: conectado e com o esquema criado. Se falhar, a próxima chamada tenta de novo. */
function connection(): Promise<Pool> {
  if (ready) return ready;
  const opening = (async () => {
    // Erro de configuração (DATABASE_POOL_SIZE, DATABASE_SSL…) já vem com a explicação certa.
    const pool = createPool();
    // Sem este ouvinte, uma conexão ociosa derrubada pelo provedor encerraria o processo.
    pool.on('error', (error) =>
      console.warn('[deliverydq] uma conexão com o Postgres caiu e será reaberta:', error.message)
    );
    try {
      await migrate(pool);
      return pool;
    } catch (error) {
      await pool.end().catch(() => undefined);
      throw connectionError(error);
    }
  })();
  ready = opening;
  opening.catch(() => {
    if (ready === opening) ready = undefined;
  });
  return opening;
}

/** Conecta e prepara o esquema. Devolve a descrição do banco para o log de inicialização. */
export async function preparePostgres(): Promise<string> {
  await connection();
  return `Postgres em ${describeDatabaseUrl()}`;
}

/** Fecha o pool (encerramento do servidor e testes). O próximo uso abre outro. */
export async function closePostgres() {
  const current = ready;
  ready = undefined;
  const pool = await current?.catch(() => undefined);
  await pool?.end();
}

async function withClient<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await connection()).connect();
  try {
    const result = await work(client);
    client.release();
    return result;
  } catch (error) {
    client.release(isServerError(error) ? undefined : (error as Error));
    throw error;
  }
}

/** Transação de gravação numa coleção, com as travas descritas no topo do arquivo. */
async function inCollectionTransaction<T>(name: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
  // READ COMMITTED explícito: cada comando enxerga o que foi confirmado até ali, então a
  // leitura feita depois de ganhar a trava já inclui a gravação de quem a tinha antes.
  // (Em REPEATABLE READ a "foto" seria tirada antes de esperar a trava e uma gravação se perderia.)
  return transaction(
    await connection(),
    `BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`,
    async (client) => {
      await client.query('SELECT pg_advisory_xact_lock_shared($1, $2)', [LOCK_DATABASE, KEY_ALL_DATA]);
      await client.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [LOCK_COLLECTION, name]);
      return work(client);
    }
  );
}

/* ---------- leitura e gravação ---------- */

async function loadRows(client: PoolClient, name: string): Promise<string[]> {
  const { rows } = await client.query<{ data: string }>(
    `SELECT data FROM ${RECORDS_TABLE} WHERE collection = $1 ORDER BY position`,
    [name]
  );
  return rows.map((row) => row.data);
}

/** Valores das colunas indexadas, iguais ao `json_extract` do SQLite: só texto conta. */
function indexedValues(data: string): (string | null)[] {
  const document = JSON.parse(data) as Record<string, unknown> | null;
  return (Object.keys(COLUMNS) as IndexedField[]).map((field) => {
    const value = document && typeof document === 'object' ? document[field] : undefined;
    return typeof value === 'string' ? value : null;
  });
}

/** Insere (ou substitui, com `upsert`) as linhas em lotes, uma consulta por lote. */
async function insertRows(client: PoolClient, rows: RecordRow[], upsert: boolean) {
  const conflict = upsert
    ? 'ON CONFLICT (collection, position) DO UPDATE SET data = EXCLUDED.data, item_id = EXCLUDED.item_id, business_id = EXCLUDED.business_id, user_id = EXCLUDED.user_id, access_token = EXCLUDED.access_token'
    : '';
  let start = 0;
  while (start < rows.length) {
    let end = start;
    let characters = 0;
    while (
      end < rows.length &&
      end - start < BATCH_ROWS &&
      (end === start || characters + rows[end].data.length <= BATCH_CHARACTERS)
    ) {
      characters += rows[end].data.length;
      end++;
    }
    const batch = rows.slice(start, end);
    const indexed = batch.map((row) => indexedValues(row.data));
    await client.query(
      `INSERT INTO ${RECORDS_TABLE} (collection, position, data, item_id, business_id, user_id, access_token)
       SELECT * FROM unnest($1::text[], $2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) ${conflict}`,
      [
        batch.map((row) => row.collection),
        batch.map((row) => row.position),
        batch.map((row) => row.data),
        ...[0, 1, 2, 3].map((column) => indexed.map((values) => values[column]))
      ]
    );
    start = end;
  }
}

/** Troca o conteúdo da coleção gravando só as posições que mudaram (como no SQLite). */
async function replaceRows(client: PoolClient, name: string, previous: string[], next: string[]) {
  const changed: RecordRow[] = [];
  for (let position = 0; position < next.length; position++) {
    if (previous[position] !== next[position]) changed.push({ collection: name, position, data: next[position] });
  }
  await insertRows(client, changed, true);
  if (previous.length > next.length)
    await client.query(`DELETE FROM ${RECORDS_TABLE} WHERE collection = $1 AND position >= $2`, [name, next.length]);
}

export async function readCollection<T>(name: string): Promise<T[]> {
  // Um comando só: enxerga a coleção inteira como estava num instante, nunca uma gravação pela metade.
  return parseRows<T>(name, await withClient((client) => loadRows(client, name)));
}

export async function readCollectionBy<T>(name: string, field: IndexedField, value: string): Promise<T[]> {
  // `field` vem de uma lista fixa (IndexedField), nunca do usuário: seguro de interpolar.
  const column = COLUMNS[field];
  const { rows } = await withClient((client) =>
    client.query<{ data: string }>(
      `SELECT data FROM ${RECORDS_TABLE} WHERE collection = $1 AND ${column} = $2 ORDER BY position`,
      [name, value]
    )
  );
  return parseRows<T>(
    name,
    rows.map((row) => row.data)
  );
}

export async function findOne<T>(name: string, id: string): Promise<T | undefined> {
  const { rows } = await withClient((client) =>
    client.query<{ data: string }>(
      `SELECT data FROM ${RECORDS_TABLE} WHERE collection = $1 AND item_id = $2 ORDER BY position LIMIT 1`,
      [name, id]
    )
  );
  return rows[0] ? parseRows<T>(name, [rows[0].data])[0] : undefined;
}

export async function writeCollection<T>(name: string, data: T[]): Promise<void> {
  const next = serialize(name, data);
  await inCollectionTransaction(name, async (client) => replaceRows(client, name, await loadRows(client, name), next));
}

export async function mutateCollection<T, R>(
  name: string,
  mutate: (items: T[]) => { items: T[]; result: R } | null
): Promise<R | null> {
  return inCollectionTransaction(name, async (client) => {
    const previous = await loadRows(client, name);
    const outcome = mutate(parseRows<T>(name, previous));
    if (!outcome) return null;
    await replaceRows(client, name, previous, serialize(name, outcome.items));
    return outcome.result;
  });
}

/* ---------- banco inteiro: cópia, restauração e migração ---------- */

/** Erro da migração quando o destino já tem dados e a substituição não foi pedida. */
export class DestinationNotEmptyError extends Error {}

export type CollectionTotals = Record<string, { records: number; characters: number }>;

/** Quantidade de documentos e de caracteres por coleção (para conferir uma migração). */
export async function collectionTotals(client?: PoolClient): Promise<CollectionTotals> {
  const query = (target: PoolClient) =>
    target.query<{ collection: string; records: number; characters: string }>(
      `SELECT collection, count(*)::int AS records, coalesce(sum(length(data)), 0)::text AS characters FROM ${RECORDS_TABLE} GROUP BY collection ORDER BY collection`
    );
  const { rows } = client ? await query(client) : await withClient(query);
  return Object.fromEntries(
    rows.map((row) => [row.collection, { records: row.records, characters: Number(row.characters) }])
  );
}

export type ReplaceOptions = {
  /** Recusa (DestinationNotEmptyError) se já houver qualquer documento. */
  requireEmpty?: boolean;
  /** Conferência final, dentro da transação: se lançar, nada é gravado. */
  verify?: (client: PoolClient, summary: BackupSummary) => Promise<void>;
  /** Anotação em deliverydq_meta, gravada junto. */
  meta?: { key: string; value: string };
};

/**
 * Substitui todos os documentos pelos de `rows`, numa única transação: se algo
 * falhar no meio (arquivo danificado, conexão), o banco continua como estava.
 * `rows` vem agrupado por coleção; as posições são renumeradas 0, 1, 2… na ordem recebida.
 * Enquanto isso, leituras continuam vendo os dados antigos e gravações esperam.
 */
export async function replaceAllRecords(
  rows: AsyncIterable<RecordRow> | Iterable<RecordRow>,
  options: ReplaceOptions = {}
): Promise<BackupSummary> {
  return transaction(
    await connection(),
    `BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`,
    async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK_DATABASE, KEY_ALL_DATA]);
      if (options.requireEmpty) {
        const { rows: existing } = await client.query<{ has: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM ${RECORDS_TABLE}) AS has`
        );
        if (existing[0]?.has) throw new DestinationNotEmptyError('O banco Postgres de destino já tem dados.');
      }
      await client.query(`DELETE FROM ${RECORDS_TABLE}`);

      const seen = new Set<string>();
      let current: string | undefined;
      let position = 0;
      let records = 0;
      let batch: RecordRow[] = [];
      let characters = 0;
      for await (const row of rows) {
        if (row.collection !== current) {
          if (seen.has(row.collection)) throw new Error(`A coleção "${row.collection}" veio em partes separadas.`);
          seen.add(row.collection);
          current = row.collection;
          position = 0;
        }
        batch.push({ collection: row.collection, position: position++, data: row.data });
        characters += row.data.length;
        records++;
        if (batch.length >= BATCH_ROWS || characters >= BATCH_CHARACTERS) {
          await insertRows(client, batch, false);
          batch = [];
          characters = 0;
        }
      }
      await insertRows(client, batch, false);
      const summary = { records, collections: seen.size };
      if (options.meta) {
        await client.query(
          `INSERT INTO ${META_TABLE} (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [options.meta.key, options.meta.value]
        );
      }
      await options.verify?.(client, summary);
      return summary;
    }
  );
}

/** Documentos em ordem de coleção e posição, lidos aos poucos (o banco pode ser grande). */
async function* allRows(client: PoolClient): AsyncGenerator<RecordRow> {
  let after: RecordRow | undefined;
  for (;;) {
    const { rows } = after
      ? await client.query<RecordRow>(
          `SELECT collection, position, data FROM ${RECORDS_TABLE} WHERE (collection, position) > ($1, $2) ORDER BY collection, position LIMIT ${EXPORT_PAGE}`,
          [after.collection, after.position]
        )
      : await client.query<RecordRow>(
          `SELECT collection, position, data FROM ${RECORDS_TABLE} ORDER BY collection, position LIMIT ${EXPORT_PAGE}`
        );
    yield* rows;
    if (rows.length < EXPORT_PAGE) return;
    after = rows[rows.length - 1];
  }
}

/**
 * Exportação lógica do banco inteiro em `target` (.json.gz; o arquivo não pode existir).
 * REPEATABLE READ: todas as páginas vêm do mesmo instante, sem travar quem grava.
 */
export async function exportDatabase(target: string): Promise<BackupSummary> {
  return transaction(await connection(), 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', (client) =>
    writeLogicalBackup(target, allRows(client), 'postgres')
  );
}

/** Confere se o arquivo é uma exportação do Delivery das Quebradas íntegra antes de qualquer restauração. */
export async function inspectBackupFile(file: string): Promise<BackupSummary> {
  if (!isLogicalBackupFile(file)) {
    if (isSqliteFile(file))
      throw new InvalidBackupError(
        'Esta cópia está no formato do SQLite (.db). Com o banco Postgres, os dados de um arquivo .db são importados pelo comando "npm run db:migrar-postgres".'
      );
    throw notABackup();
  }
  return inspectLogicalBackup(file);
}

/** Substitui todos os dados pelos da exportação `source`. Use `inspectBackupFile` antes. */
export async function restoreFromFile(source: string): Promise<BackupSummary> {
  return replaceAllRecords(readLogicalBackup(source));
}
