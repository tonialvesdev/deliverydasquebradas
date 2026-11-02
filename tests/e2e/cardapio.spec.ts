import {
  abrirPdv,
  cartaoDoPedido,
  entrarPelaApi,
  iniciarSessao,
  irParaEtapa,
  lojaDemo,
  type Loja,
  type Sessao
} from './ajudas';
import { expect, test } from './fixtures';

let sessao: Sessao;
let loja: Loja;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
  loja = await lojaDemo(request, sessao);
});

test.describe('cardápio digital público', () => {
  test('adiciona produto, finaliza retirada, acompanha o pedido e ele aparece no PDV', async ({ page }) => {
    const cliente = `Cliente Site ${Date.now()}`;
    await iniciarSessao(page, sessao); // só para conferir o PDV no fim; o cardápio é público

    await page.goto(`/pedido/${loja.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Seu pedido, do seu jeito.' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: loja.produto.name })).toBeVisible();

    // Adiciona o produto e abre o carrinho.
    await page
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { level: 2, name: loja.produto.name }) })
      .getByRole('button', { name: 'Adicionar', exact: true })
      .click();
    const barra = page.getByRole('button', { name: /Ver carrinho/ });
    await expect(barra).toBeVisible();
    await barra.click();
    const carrinho = page.getByRole('dialog', { name: 'Carrinho' });
    await expect(carrinho.getByText(loja.produto.name)).toBeVisible();
    await carrinho.getByRole('button', { name: 'Continuar' }).click();

    // Finalização: retirada no balcão, pagamento em dinheiro.
    await expect(page.getByRole('heading', { name: 'Onde entregamos seu pedido?' })).toBeVisible();
    await page.getByLabel('Nome', { exact: true }).fill(cliente);
    await page.getByLabel('WhatsApp', { exact: true }).fill('(11) 99999-0001');
    await page.getByRole('button', { name: /^Retirada/ }).click();
    await page.getByRole('radio', { name: 'Dinheiro' }).check();
    await page.getByRole('button', { name: /^Fazer pedido/ }).click();

    // Tela de acompanhamento.
    await expect(page).toHaveURL(/\/pedido\/status\/[\w-]+/);
    await expect(page.getByRole('heading', { level: 1, name: /^Pedido #\d+$/ })).toBeVisible();
    await expect(page.getByText('Pedido confirmado')).toBeVisible();
    await expect(page.getByText(loja.produto.name)).toBeVisible();

    // O pedido chegou ao PDV da loja.
    await abrirPdv(page);
    await irParaEtapa(page, 'waiting');
    await expect(cartaoDoPedido(page, cliente)).toBeVisible();
  });
});
