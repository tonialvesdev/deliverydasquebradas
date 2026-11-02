import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';

/**
 * Prepara o app desktop: interface (dist), servidor local (desktop/server.cjs) e
 * desktop/config.json com os padrões desta distribuição, lidos das variáveis:
 * - MAISPEDIDO_CLOUD_URL: servidor na nuvem (ex.: https://app.seudominio.com.br). Com ele, o app
 *   instalado abre direto na nuvem; sem ele, funciona só no computador, como antes.
 * - MAISPEDIDO_UPDATE_URL: de onde vêm as atualizações (padrão: <nuvem>/downloads/desktop).
 * - ERROR_REPORT_KEY: a mesma ERROR_INGEST_KEY do servidor central, para os erros chegarem lá.
 */
const shell = (command) =>
  process.platform === 'win32'
    ? execFileSync('cmd.exe', ['/d', '/s', '/c', command], { stdio: 'inherit' })
    : execFileSync('sh', ['-c', command], { stdio: 'inherit' });

shell('npm run build');
mkdirSync('desktop', { recursive: true });
copyFileSync('data/demo-account.json', 'desktop/demo-account.json');

const env = (name) => (process.env[name] ?? '').trim().replace(/\/$/, '');
writeFileSync(
  'desktop/config.json',
  `${JSON.stringify({ cloudUrl: env('MAISPEDIDO_CLOUD_URL'), updateUrl: env('MAISPEDIDO_UPDATE_URL'), errorReportKey: env('ERROR_REPORT_KEY') }, null, 2)}\n`
);

await build({
  entryPoints: ['server/app.ts'],
  outfile: 'desktop/server.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  minify: false,
  // O app desktop é sempre SQLite local: a DATABASE_URL do computador (se houver) nem é lida,
  // e o driver do Postgres não entra no pacote (o código que o carrega nunca roda aqui).
  external: ['pg', 'pg-native'],
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.DATABASE_URL': 'undefined' }
});
