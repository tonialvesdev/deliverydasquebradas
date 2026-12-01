import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DATABASE_FILE,
  dataDirectoryPath,
  inspectSqliteBackup,
  readSqliteRecords,
  sqliteCollectionTotals
} from './repository';
import {
  closePostgres,
  collectionTotals,
  describeDatabaseUrl,
  DestinationNotEmptyError,
  preparePostgres,
  replaceAllRecords,
  type CollectionTotals
} from './postgres';

/**
 * Copia todos os dados de um SQLite do Delivery das Quebradas para o Postgres da DATABASE_URL.
 *
 *   npm run db:migrar-postgres                 (origem: DELIVERYDQ_DATA_DIR/deliverydq.db)
 *   npm run db:migrar-postgres -- --substituir (apaga o que já houver no Postgres)
 *   npm run db:migrar-postgres -- --origem C:\caminho\deliverydq.db
 *
 * - A origem só é lida (aberta somente para leitura): nada é apagado nem alterado nela.
 * - Tudo entra numa única transação, e a quantidade de documentos (e de caracteres)
 *   de cada coleção é conferida antes de confirmar. Se não bater, nada fica gravado.
 * - Se o Postgres já tiver dados, recusa, a não ser com --substituir.
 */

export type MigrationResult = { records: number; collections: number; totals: CollectionTotals };

export class MigrationError extends Error {}

function compare(source: CollectionTotals, target: CollectionTotals) {
  const names = [...new Set([...Object.keys(source), ...Object.keys(target)])].sort();
  const differences = names.filter(
    (name) => source[name]?.records !== target[name]?.records || source[name]?.characters !== target[name]?.characters
  );
  if (differences.length) {
    const detail = differences
      .map((name) => `${name}: origem ${source[name]?.records ?? 0}, destino ${target[name]?.records ?? 0}`)
      .join('; ');
    throw new MigrationError(`A conferência falhou e nada foi gravado (${detail}).`);
  }
}

export async function migrateSqliteToPostgres(options: {
  source: string;
  replace?: boolean;
}): Promise<MigrationResult> {
  const source = path.resolve(options.source);
  if (!existsSync(source))
    throw new MigrationError(
      `Banco SQLite não encontrado em ${source}. Defina DELIVERYDQ_DATA_DIR (a pasta onde está o deliverydq.db) ou use --origem.`
    );
  // Recusa arquivo que não seja um banco do Delivery das Quebradas íntegro, com a mesma checagem da restauração.
  inspectSqliteBackup(source);
  const expected = sqliteCollectionTotals(source);

  await preparePostgres();
  try {
    const summary = await replaceAllRecords(readSqliteRecords(source), {
      requireEmpty: !options.replace,
      meta: { key: 'migrado-do-sqlite', value: JSON.stringify({ origem: source, em: new Date().toISOString() }) },
      verify: async (client) => compare(expected, await collectionTotals(client))
    });
    return { ...summary, totals: expected };
  } catch (error) {
    if (error instanceof DestinationNotEmptyError) {
      throw new MigrationError(
        'O banco Postgres de destino já tem dados. Nada foi alterado. Para apagar o que está lá e copiar de novo, rode com --substituir.'
      );
    }
    throw error;
  }
}

function argument(name: string) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  await import('../env');
  if (!process.env.DATABASE_URL?.trim())
    throw new MigrationError('Defina DATABASE_URL (no .env ou no ambiente) com o endereço do Postgres de destino.');
  const source = argument('--origem') ?? path.join(dataDirectoryPath(), DATABASE_FILE);
  const replace = process.argv.includes('--substituir');
  console.log(`Origem:  ${path.resolve(source)} (somente leitura)`);
  console.log(`Destino: Postgres em ${describeDatabaseUrl()}${replace ? ' (o conteúdo atual será substituído)' : ''}`);
  const result = await migrateSqliteToPostgres({ source, replace });
  for (const [name, totals] of Object.entries(result.totals))
    console.log(`  ${name.padEnd(28)} ${String(totals.records).padStart(8)} documentos`);
  console.log(
    `Pronto: ${result.records} documentos em ${result.collections} coleções, conferidos coleção por coleção.`
  );
}

/**
 * Roda a migração com os argumentos da linha de comando. É o que o `npm run db:migrar-postgres`
 * faz, e também a entrada do arquivo empacotado (dist-server/migrar-postgres.cjs), usado onde
 * não há os fontes nem o tsx, como dentro do contêiner Docker.
 */
export function runMigrationFromCommandLine() {
  return main()
    .catch((error) => {
      console.error(`Migração não concluída: ${(error as Error).message}`);
      process.exitCode = 1;
    })
    .finally(() => closePostgres());
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  void runMigrationFromCommandLine();
}
