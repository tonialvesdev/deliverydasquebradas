import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { createPgConfig } from '@electric-sql/pglite/node-postgres';

/**
 * Postgres de verdade, em memória (PGlite, compilado para WebAssembly), para os
 * testes rodarem o modo Postgres sem precisar de um servidor instalado.
 * Só para testes: nada do servidor importa este arquivo.
 */

/** Endereço fictício: só serve para ligar o modo Postgres (a conexão vem do PGlite). */
export const TEST_DATABASE_URL = 'postgres://teste:segredo@pglite-em-memoria:5432/deliverydq';

let shared: PGlite | undefined;

/** Uma instância por arquivo de teste (criar leva ~1 s); `resetPglite` limpa entre os testes. */
export async function testPglite(): Promise<PGlite> {
  shared ??= new PGlite();
  await shared.waitReady;
  return shared;
}

/** Apaga as tabelas do Delivery das Quebradas: o próximo uso recria o esquema do zero. */
export async function resetPglite() {
  const db = await testPglite();
  await db.exec('DROP TABLE IF EXISTS deliverydq_records; DROP TABLE IF EXISTS deliverydq_meta;');
}

export async function closePglite() {
  await shared?.close();
  shared = undefined;
}

/**
 * Faz o módulo `./postgres` carregado agora usar o PGlite. Chame depois de cada
 * `vi.resetModules()` + import do repositório, pois o módulo é recarregado.
 * O PGlite atende uma conexão só, então o pool tem tamanho 1.
 */
export async function connectRepositoryToPglite() {
  const db = await testPglite();
  const postgres = await import('./postgres');
  postgres.setPoolFactory(() => new pg.Pool({ ...createPgConfig(db), idleTimeoutMillis: 0 }));
  return postgres;
}
