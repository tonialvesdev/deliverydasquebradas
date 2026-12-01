import { definirTema } from './ajudas';
import { expect, test } from './fixtures';

test.describe('página inicial', () => {
  test('modo noite: os botões limão continuam com o texto escuro (a regra geral dos links não vence)', async ({
    page
  }) => {
    await definirTema(page, 'dark');
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const escuro = 'rgb(33, 30, 27)';
    await expect(page.locator('.lp-top a.lp-btn')).toHaveCSS('color', escuro);
    await expect(page.locator('.lp-hero a.lp-btn').first()).toHaveCSS('color', escuro);
    await expect(page.locator('#planos a.lp-plan-cta.is-primary').first()).toHaveCSS('color', escuro);
  });
});
