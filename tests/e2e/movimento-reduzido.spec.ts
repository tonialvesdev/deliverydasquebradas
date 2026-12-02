import { abrirModulo, entrarPelaApi, iniciarSessao, lojaDemo, type Loja, type Sessao } from './ajudas';
import { expect, test } from './fixtures';

// Pessoa que pediu "reduzir movimento" no sistema operacional: nada pode quebrar nem ficar animando.
test.use({ reducedMotion: 'reduce' });

let sessao: Sessao;
let loja: Loja;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
  loja = await lojaDemo(request, sessao);
});

const animacoesRodando = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((animacao) => animacao.playState === 'running' && animacao.effect?.getTiming().iterations !== Infinity)
        .length
  );

test.describe('movimento reduzido', () => {
  test('cardápio: adicionar ao carrinho funciona sem foto voando', async ({ page }) => {
    await page.goto(`/pedido/${loja.slug}`);
    await expect(page.getByRole('heading', { level: 2, name: loja.produto.name })).toBeVisible();
    await page
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { level: 2, name: loja.produto.name }) })
      .getByRole('button', { name: 'Adicionar', exact: true })
      .click();
    await expect(page.getByRole('button', { name: /Ver carrinho/ })).toBeVisible();
    await expect(page.locator('.motion-fly-ghost')).toHaveCount(0);
    await page.getByRole('button', { name: /Ver carrinho/ }).click();
    await expect(page.getByRole('dialog', { name: 'Carrinho' })).toBeVisible();
    await page.waitForTimeout(600);
    expect(await animacoesRodando(page), 'animações finitas ainda rodando').toBe(0);
  });

  test('painel: navegar entre módulos e abrir o gestor de pedidos', async ({ page }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await expect(page.locator('.painel-trilho')).toBeVisible();
    await abrirModulo(page, 'Entregadores');
    await expect(page.getByRole('heading', { level: 1, name: 'Entregadores' })).toBeVisible();
    await page.getByRole('button', { name: '‹ Início' }).first().dispatchEvent('click');
    await abrirModulo(page, 'Gestor de pedidos');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  });
});
