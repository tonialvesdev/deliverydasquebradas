import { build } from 'esbuild';

/**
 * Servidor de produção num único arquivo (dist-server/index.cjs), executado com
 * "node" puro: não precisa do tsx nem das dependências de desenvolvimento no servidor.
 */
await build({
  entryPoints: ['server/index.ts'],
  outfile: 'dist-server/index.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  minify: false,
  // O `pg` entra no arquivo; o "pg-native" (driver opcional em C) não é usado e fica de fora.
  external: ['pg-native'],
  logLevel: 'info'
});
