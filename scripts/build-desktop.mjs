import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';

execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm run build'], { stdio: 'inherit' });
mkdirSync('desktop', { recursive: true });
copyFileSync('data/demo-account.json', 'desktop/demo-account.json');
await build({
  entryPoints: ['server/app.ts'],
  outfile: 'desktop/server.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  minify: false,
  define: { 'process.env.NODE_ENV': '"production"' }
});
