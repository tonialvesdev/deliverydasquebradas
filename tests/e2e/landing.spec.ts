import { definirTema } from './ajudas';
import { expect, test } from './fixtures';

test.describe('página inicial', () => {
  test('modo noite: os botões laranja continuam com o texto escuro (a regra geral dos links não vence)', async ({
    page
  }) => {
    await definirTema(page, 'dark');
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const escuro = 'rgb(23, 23, 23)';
    await expect(page.locator('.ld-nav a.ld-btn.primary')).toHaveCSS('color', escuro);
    await expect(page.locator('.ld-hero a.ld-btn.primary')).toHaveCSS('color', escuro);
    await expect(page.locator('#lojas a.ld-btn.primary')).toHaveCSS('color', escuro);
  });
});

test('o botão principal leva ao app de pedidos', async ({ page }) => {
  await page.goto('/');
  await page.locator('.ld-hero a.ld-btn', { hasText: 'Pedir agora' }).click();
  await expect(page).toHaveURL(/\/pedir$/);
  await expect(page.getByRole('heading', { name: /Lojas/ })).toBeVisible();
});
