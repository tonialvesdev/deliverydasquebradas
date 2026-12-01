import { definirTema, entrarPelaApi, iniciarSessao, type Sessao } from './ajudas';
import { expect, test } from './fixtures';

const LARGURAS = [390, 768, 1440] as const;
const TEMAS = ['light', 'dark'] as const;

let sessao: Sessao;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
});

// Este arquivo define a largura de cada checagem: não precisa repetir nos dois projetos.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'as larguras são definidas dentro do teste');
});

/** Rolagem horizontal = a página é mais larga que a janela. */
async function larguraExcedente(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const documento = document.documentElement;
    const largos = [...document.querySelectorAll('body *')]
      .filter(
        (elemento) =>
          elemento.getBoundingClientRect().right > window.innerWidth + 1 &&
          getComputedStyle(elemento).position !== 'fixed'
      )
      .slice(0, 5)
      .map((elemento) => `${elemento.tagName.toLowerCase()}.${String(elemento.className).slice(0, 40)}`);
    return { rolagem: documento.scrollWidth, janela: window.innerWidth, largos };
  });
}

test.describe('sem rolagem horizontal', () => {
  for (const largura of LARGURAS) {
    for (const tema of TEMAS) {
      test(`página inicial a ${largura}px (${tema})`, async ({ page }) => {
        await page.setViewportSize({ width: largura, height: 900 });
        await definirTema(page, tema);
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const medida = await larguraExcedente(page);
        expect(medida.rolagem, JSON.stringify(medida)).toBeLessThanOrEqual(medida.janela);
      });

      test(`app de pedidos a ${largura}px (${tema})`, async ({ page }) => {
        await page.setViewportSize({ width: largura, height: 900 });
        await definirTema(page, tema);
        await page.goto('/pedir');
        await expect(page.getByRole('heading', { name: /Lojas/ })).toBeVisible();
        await page.waitForLoadState('networkidle');
        const medida = await larguraExcedente(page);
        expect(medida.rolagem, JSON.stringify(medida)).toBeLessThanOrEqual(medida.janela);
      });

      test(`planos a ${largura}px (${tema})`, async ({ page }) => {
        await page.setViewportSize({ width: largura, height: 900 });
        await iniciarSessao(page, sessao, tema);
        await page.goto('/planos');
        await expect(page).toHaveURL(/\/planos/);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const medida = await larguraExcedente(page);
        expect(medida.rolagem, JSON.stringify(medida)).toBeLessThanOrEqual(medida.janela);
      });
    }
  }
});
