import {
  abrirGestor,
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
  test('adiciona produto, finaliza retirada, acompanha o pedido e ele aparece no gestor de pedidos', async ({
    page
  }) => {
    const cliente = `Cliente Site ${Date.now()}`;
    await iniciarSessao(page, sessao); // só para conferir o gestor de pedidos no fim; o cardápio é público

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
    await page.getByLabel(/^(WhatsApp|Celular)$/).fill('(11) 99999-0001');
    await page.getByRole('button', { name: /^Retirada/ }).click();
    await page.getByRole('radio', { name: 'Dinheiro' }).check();
    await page.getByRole('button', { name: /^Fazer pedido/ }).click();

    // Tela de acompanhamento.
    await expect(page).toHaveURL(/\/pedido\/status\/[\w-]+/);
    await expect(page.getByRole('heading', { level: 1, name: /^Pedido #\d+$/ })).toBeVisible();
    await expect(page.getByText('Pedido confirmado')).toBeVisible();
    await expect(page.getByText(loja.produto.name)).toBeVisible();

    // O pedido chegou ao gestor de pedidos da loja.
    await abrirGestor(page);
    await irParaEtapa(page, 'waiting');
    await expect(cartaoDoPedido(page, cliente)).toBeVisible();
  });
});

test.describe('cardápio digital: item que esgota no carrinho', () => {
  test('sai do carrinho com aviso e não volta sozinho quando a loja libera', async ({ page, request }) => {
    const cabecalho = { 'x-session-token': sessao.token };
    const painel = await (await request.get('/api/storefront', { headers: cabecalho })).json();
    const produtos = painel.products as { id: string; name: string; soldOut?: boolean }[];
    const salvar = (lista: unknown[]) =>
      request.put('/api/storefront/catalog', { headers: cabecalho, data: { products: lista } });
    const cartao = (nome: string) =>
      page.getByRole('article').filter({ has: page.getByRole('heading', { level: 2, name: nome }) });

    await page.goto(`/pedido/${loja.slug}`);
    await cartao(loja.produto.name).getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.getByRole('button', { name: /Ver carrinho/ })).toBeVisible();

    // A loja esgota o item enquanto ele está no carrinho.
    expect(
      (await salvar(produtos.map((item) => (item.id === loja.produto.id ? { ...item, soldOut: true } : item)))).ok()
    ).toBeTruthy();
    try {
      await page.reload();
      await expect(page.getByRole('status').filter({ hasText: loja.produto.name })).toContainText(
        'não está mais disponível e saiu do seu carrinho'
      );
      await expect(page.getByRole('button', { name: /Ver carrinho/ })).toBeHidden();
      await expect(cartao(loja.produto.name).getByRole('button', { name: 'Esgotado' })).toBeDisabled();
    } finally {
      await salvar(produtos);
    }
    // Liberado de novo, o item não reaparece sozinho no carrinho.
    await page.reload();
    await expect(cartao(loja.produto.name).getByRole('button', { name: 'Adicionar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Ver carrinho/ })).toBeHidden();
  });
});
