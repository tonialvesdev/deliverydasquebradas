import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm run desktop:prepare'], { stdio: 'inherit' });
const output = path.join(tmpdir(), `MaisPedidoBuild-${Date.now()}`);
execFileSync('cmd.exe', ['/d', '/s', '/c', `npx electron-builder --win nsis portable --x64 --config.directories.output="${output}"`], { stdio: 'inherit' });
console.log(`\nExecutáveis gerados em: ${output}\n`);
