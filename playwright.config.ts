import { defineConfig } from '@playwright/test';

// Testes de navegador do build de produção. O servidor (tests/e2e/start-server.mjs) sobe o
// dist-server/index.cjs servindo o dist/, sempre numa pasta de dados temporária e vazia.
// Antes: `npm run build && npm run build:server` (o script `npm run test:e2e` já faz isso).
const PORTA = process.env.E2E_PORT || '3607';
const EM_CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests/e2e',
  // O servidor e o banco são compartilhados: um teste por vez, na ordem, evita que um pedido de um
  // teste apareça no quadro de outro e que os limites de tentativas do servidor atrapalhem.
  fullyParallel: false,
  workers: 1,
  forbidOnly: EM_CI,
  retries: EM_CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: EM_CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://localhost:${PORTA}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // No CI vale o Chromium instalado pelo Playwright; na máquina de quem desenvolve, o Chrome já instalado
    // (assim não baixamos outro navegador). Para usar o Chromium do Playwright aqui: E2E_CHANNEL=chromium.
    channel: EM_CI || process.env.E2E_CHANNEL === 'chromium' ? undefined : 'chrome'
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    {
      name: 'celular',
      use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    }
  ],
  webServer: {
    command: 'node tests/e2e/start-server.mjs',
    url: `http://localhost:${PORTA}/api/health`,
    // Nunca reaproveita um servidor que já esteja de pé: ele poderia ter dados reais.
    reuseExistingServer: false,
    timeout: 60_000,
    env: { E2E_PORT: PORTA },
    stdout: 'ignore',
    stderr: 'pipe'
  }
});
