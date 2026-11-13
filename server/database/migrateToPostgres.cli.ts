// Entrada do arquivo empacotado dist-server/migrar-postgres.cjs (veja scripts/build-server.mjs).
// No servidor de produção e no contêiner Docker não há os fontes nem o tsx: a migração do SQLite
// para o Postgres roda por este arquivo, com "node dist-server/migrar-postgres.cjs".
import { runMigrationFromCommandLine } from './migrateToPostgres';

void runMigrationFromCommandLine();
