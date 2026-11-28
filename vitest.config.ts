import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Mesma configuração do Vite, mais a lista do que o Vitest NÃO deve procurar: os testes de navegador
// (Playwright, em tests/e2e) rodam com `npm run test:e2e` e quebrariam aqui.
// testTimeout: os testes de rota carregam o servidor inteiro do zero e, com a suíte toda em paralelo,
// podem passar dos 5 s padrão do Vitest.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      testTimeout: 20_000,
      // O Pix online fica desligado em produção até o gateway ficar pronto; os testes cobrem ele ligado.
      // Atendente de IA e importação de cardápio com IA também estão desligados em produção (27/11/2026).
      env: { PIX_ONLINE_ATIVO: '1', ATENDENTE_IA: '1', IMPORTAR_CARDAPIO_IA: '1' },
      exclude: ['**/node_modules/**', '**/dist/**', '**/dist-server/**', '**/.claude/**', 'release*/**', 'tests/e2e/**']
    }
  })
);
