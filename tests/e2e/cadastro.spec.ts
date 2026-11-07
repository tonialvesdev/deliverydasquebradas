import { expect, test } from './fixtures';

test.describe('criação de conta', () => {
  test('quem cria a conta vai para o onboarding, não direto para o painel', async ({ page }) => {
    await page.goto('/cadastro');
    await page
      .locator('input[name="email"]')
      .fill(`nova-${Date.now()}-${Math.random().toString(36).slice(2)}@exemplo.com`);
    await page.locator('input[name="name"]').fill('Ana Exemplo');
    await page.locator('input[name="businessName"]').fill('Loja Exemplo');
    await page.locator('input[name="password"]').fill('senha-de-teste-123');
    await page.locator('button[type="submit"]').first().click();
    await expect(page).toHaveURL(/\/onboarding$/);
    // Fica no onboarding: não volta sozinho para o painel.
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByText('DIAGNÓSTICO GRATUITO')).toBeVisible();
    // O nome da loja já foi digitado no cadastro.
    await expect(page.locator('input[name="name"]')).toHaveValue('Loja Exemplo');
  });

  test('senha curta não passa pelo cadastro', async ({ page }) => {
    await page.goto('/cadastro');
    await expect(page.locator('input[name="password"]')).toHaveAttribute('minlength', '8');
  });
});
