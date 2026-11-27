import type { Page } from '@playwright/test';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// Abertura do sistema: a comanda no meio da tela enquanto carrega, destacada quando o painel (ou o login) fica pronto.
// Nos testes ela fica desligada; "?abertura=1" liga.
// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test abertura
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png` });
};

test.describe('abertura do sistema', () => {
  test('sem login: aparece, diz que abre o login e sai mostrando a tela de entrar', async ({ page }, info) => {
    await page.goto('/login?abertura=1');
    const abertura = page.locator('#abertura');
    await expect(abertura).toBeVisible();
    await page.waitForTimeout(900);
    await capturar(page, `${info.project.name}-abertura-1-carregando`);
    await expect(abertura.getByText('Abrindo o login')).toBeVisible();
    await expect(abertura).toHaveCount(0, { timeout: 6000 });
    await expect(page.getByRole('button', { name: /Entrar/ }).first()).toBeVisible();
  });

  test('logado: sai mostrando o painel', async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, 'dark');
    await page.goto('/dashboard?abertura=1');
    const abertura = page.locator('#abertura');
    await expect(abertura).toBeVisible();
    await expect(abertura.getByText('Abrindo o painel')).toBeVisible({ timeout: 8000 });
    await capturar(page, `${info.project.name}-abertura-2-pronto`);
    await expect(abertura).toHaveCount(0, { timeout: 6000 });
  });

  test('se o sistema leva para outra página antes do painel ficar pronto, a abertura sai na hora', async ({
    page,
    request
  }) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    // O painel não termina de carregar (o servidor não responde) e o sistema leva a pessoa para os planos.
    await page.route('**/api/dashboard', () => undefined);
    await page.goto('/dashboard?abertura=1');
    const abertura = page.locator('#abertura');
    await expect(abertura).toBeVisible();
    await page.evaluate(() => {
      window.history.pushState({}, '', '/planos');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    // Bem antes dos 10 s de segurança.
    await expect(abertura).toHaveCount(0, { timeout: 4000 });
  });

  test('página inicial e cardápio abrem direto, sem a abertura', async ({ page }) => {
    await page.goto('/?abertura=1');
    await expect(page.locator('#abertura')).toHaveCount(0);
  });
});
