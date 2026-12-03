import { build } from 'esbuild';

/**
 * Servidor de produção num único arquivo (dist-server/index.cjs), executado com
 * "node" puro: não precisa do tsx nem das dependências de desenvolvimento no servidor.
 */
const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  minify: false,
  // O `pg` entra no arquivo; o "pg-native" (driver opcional em C) não é usado e fica de fora.
  // O "baileys" (WhatsApp Web) carrega arquivos WebAssembly do próprio pacote: fica em node_modules
  // e só é carregado quando alguma loja conecta pelo QR Code ou pelo número.
  external: ['pg-native', 'baileys'],
  logLevel: 'info'
};

await build({ ...common, entryPoints: ['server/index.ts'], outfile: 'dist-server/index.cjs' });

/** Cria uma conta pelo terminal (a primeira, a do administrador, com o cadastro fechado). */
await build({ ...common, entryPoints: ['server/criarConta.cli.ts'], outfile: 'dist-server/criar-conta.cjs' });

/** Link de redefinição de senha pelo terminal (quando o e-mail não está configurado). */
await build({ ...common, entryPoints: ['server/linkSenha.cli.ts'], outfile: 'dist-server/link-senha.cjs' });

/**
 * Migração do SQLite para o Postgres num arquivo só (dist-server/migrar-postgres.cjs), para
 * rodar onde não há os fontes: "node dist-server/migrar-postgres.cjs [--substituir] [--origem arquivo.db]".
 * No formato CommonJS não existe import.meta.url; o trecho do script que depende dele
 * (rodar direto pelo tsx) fica desligado, e quem inicia a migração é o migrateToPostgres.cli.ts.
 */
await build({
  ...common,
  entryPoints: ['server/database/migrateToPostgres.cli.ts'],
  outfile: 'dist-server/migrar-postgres.cjs',
  define: { 'import.meta.url': '""' }
});
