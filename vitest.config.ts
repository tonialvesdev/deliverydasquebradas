import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Mesma configuração do Vite, mais a lista do que o Vitest NÃO deve procurar: os testes de navegador
// (Playwright, em tests/e2e) rodam com `npm run test:e2e` e quebrariam aqui.
export default mergeConfig(viteConfig, defineConfig({
  test: { exclude: ['**/node_modules/**', '**/dist/**', '**/dist-server/**', '**/.claude/**', 'release*/**', 'tests/e2e/**'] },
}));
