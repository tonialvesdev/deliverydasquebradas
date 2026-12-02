import {
  abrirGestor,
  cartaoDoPedido,
  colunaDaEtapa,
  criarPedido,
  entrarPelaApi,
  irParaEtapa,
  iniciarSessao,
  lojaDemo,
  type Sessao
} from './ajudas';
import { expect, test } from './fixtures';

let sessao: Sessao;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
});

test.describe('gestor de pedidos', () => {
  test('o pedido do cliente chega em Novos e passa por preparo, pronto e finalizado', async ({ page, request }) => {
    const cliente = `Retirada ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirGestor(page);
    await criarPedido(request, sessao, cliente);

    await irParaEtapa(page, 'waiting');
    const cartao = cartaoDoPedido(page, cliente);
    await expect(colunaDaEtapa(page, 'waiting').filter({ has: cartao })).toBeVisible({ timeout: 20_000 });

    await cartao.getByRole('button', { name: /Aceitar pedido/ }).click();
    await irParaEtapa(page, 'preparing');
    await expect(colunaDaEtapa(page, 'preparing').filter({ has: cartaoDoPedido(page, cliente) })).toBeVisible();

    await cartaoDoPedido(page, cliente)
      .getByRole('button', { name: /Pedido pronto/ })
      .click();
    await irParaEtapa(page, 'ready');
    await expect(colunaDaEtapa(page, 'ready').filter({ has: cartaoDoPedido(page, cliente) })).toBeVisible();

    // Retirada não passa por "Em rota": de pronto vai direto para finalizado.
    await cartaoDoPedido(page, cliente)
      .getByRole('button', { name: /Cliente retirou/ })
      .click();
    await irParaEtapa(page, 'finished');
    await expect(colunaDaEtapa(page, 'finished').filter({ has: cartaoDoPedido(page, cliente) })).toBeVisible();
  });

  test('pedido de entrega passa por Em rota e aparece na aba Em rota', async ({ page, request }) => {
    const cliente = `Entrega ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirGestor(page);
    await criarPedido(request, sessao, cliente, {
      fulfillment: 'delivery',
      status: 'preparing',
      address: {
        cep: '22775-040',
        street: 'Rua Dom Maurício',
        number: '95',
        complement: '',
        neighborhood: 'Curicica',
        city: 'Rio de Janeiro',
        state: 'RJ'
      }
    });
    await irParaEtapa(page, 'preparing');
    await cartaoDoPedido(page, cliente)
      .getByRole('button', { name: /Pedido pronto/ })
      .click({ timeout: 20_000 });
    await irParaEtapa(page, 'ready');
    await cartaoDoPedido(page, cliente)
      .getByRole('button', { name: /Saiu para entrega/ })
      .click();
    await irParaEtapa(page, 'delivery');
    await expect(colunaDaEtapa(page, 'delivery').filter({ has: cartaoDoPedido(page, cliente) })).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Telas do gestor de pedidos' })
      .getByRole('button', { name: /Em rota/ })
      .click();
    await expect(page.getByRole('region', { name: 'Entregas em rota' })).toContainText(cliente);
  });

  test('o pedido abre ao lado do quadro e fecha', async ({ page, request }) => {
    const cliente = `Detalhe ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirGestor(page);
    await criarPedido(request, sessao, cliente);
    await irParaEtapa(page, 'waiting');
    await cartaoDoPedido(page, cliente).click({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Itens do pedido' })).toBeVisible();
    // O quadro continua na tela, com o pedido aberto ao lado.
    await expect(colunaDaEtapa(page, 'waiting')).toBeVisible();
    await page.getByRole('button', { name: 'Fechar o pedido' }).click();
    await expect(page.getByRole('heading', { name: 'Itens do pedido' })).toHaveCount(0);
  });

  test('cancelar o pedido pelo painel lateral', async ({ page, request }) => {
    const cliente = `Cancelar ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirGestor(page);
    await criarPedido(request, sessao, cliente);
    await irParaEtapa(page, 'waiting');
    await cartaoDoPedido(page, cliente).click({ timeout: 20_000 });
    await page.locator('.pdv-order-detail button.danger', { hasText: 'Cancelar' }).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('button', { name: 'Cancelar pedido' }).click();
    const fechar = dialogo.getByRole('button', { name: 'Fechar' });
    if (await fechar.isVisible().catch(() => false)) await fechar.click();
    await irParaEtapa(page, 'finished');
    await expect(colunaDaEtapa(page, 'finished').filter({ has: cartaoDoPedido(page, cliente) })).toContainText(
      'Cancelado'
    );
  });

  test('esgotar e repor um item pelo cardápio rápido', async ({ page, request }) => {
    const loja = await lojaDemo(request, sessao);
    await iniciarSessao(page, sessao);
    await abrirGestor(page);
    await page
      .getByRole('navigation', { name: 'Telas do gestor de pedidos' })
      .getByRole('button', { name: /Cardápio/ })
      .click();
    const linha = page
      .getByRole('region', { name: 'Cardápio rápido' })
      .getByRole('listitem')
      .filter({ hasText: loja.produto.name });
    await linha.getByRole('button', { name: 'Esgotar' }).click();
    await expect(linha).toContainText('Esgotado');
    await linha.getByRole('button', { name: 'Repor' }).click();
    await expect(linha).toContainText('À venda');
  });
});
