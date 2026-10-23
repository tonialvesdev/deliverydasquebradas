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
  logLevel: 'info'
});
