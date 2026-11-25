import {
  abrirPdv,
  cartaoDoPedido,
  criarPedidoNoBalcao,
  entrarPelaApi,
  irParaEtapa,
  iniciarSessao,
  type Sessao
} from './ajudas';
import { expect, test } from './fixtures';

let sessao: Sessao;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
});

test.describe('PDV', () => {
  test('cria um pedido no balcão, vê no quadro e avança a etapa', async ({ page }) => {
    const cliente = `Balcao ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirPdv(page);

    await criarPedidoNoBalcao(page, cliente);

    // O pedido novo entra na primeira etapa, esperando aceite.
    await irParaEtapa(page, 'waiting');
    const cartao = cartaoDoPedido(page, cliente);
    await expect(cartao).toBeVisible();
    await expect(page.locator('.pdv-column.waiting').filter({ has: cartao })).toBeVisible();

    // Avançar: "Aceitar pedido" leva para "Em preparo".
    await cartao.getByRole('button', { name: /Aceitar pedido/ }).click();
    await irParaEtapa(page, 'preparing');
    await expect(page.locator('.pdv-column.preparing').filter({ has: cartaoDoPedido(page, cliente) })).toBeVisible();
    await expect(page.locator('.pdv-column.waiting').filter({ has: cartaoDoPedido(page, cliente) })).toHaveCount(0);

    // E o próximo botão da etapa seguinte aparece no cartão.
    await expect(cartaoDoPedido(page, cliente).getByRole('button', { name: /Saiu para entrega/ })).toBeVisible();
  });

  test('o detalhe do pedido abre pelo cartão', async ({ page }) => {
    const cliente = `Detalhe ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirPdv(page);
    await criarPedidoNoBalcao(page, cliente);
    await irParaEtapa(page, 'waiting');
    await cartaoDoPedido(page, cliente).click();
    await expect(page.getByRole('heading', { name: 'Itens do pedido' })).toBeVisible();
    await expect(page.getByText(cliente).first()).toBeVisible();
    await page.getByRole('button', { name: 'Voltar ao painel' }).dispatchEvent('click');
    await expect(page.getByRole('heading', { name: 'PDV', exact: true })).toBeVisible();
  });

  test('cancelar o pedido volta para o quadro do PDV', async ({ page }) => {
    const cliente = `Cancelar ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirPdv(page);
    await criarPedidoNoBalcao(page, cliente);
    await irParaEtapa(page, 'waiting');
    await cartaoDoPedido(page, cliente).click();
    await expect(page.getByRole('heading', { name: 'Itens do pedido' })).toBeVisible();
    await page.locator('.pdv-order-detail button.danger', { hasText: 'Cancelar' }).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('button', { name: 'Cancelar pedido' }).click();
    // Sem o WhatsApp automático, a janela oferece a mensagem pronta; fechar também volta para o quadro.
    const fechar = dialogo.getByRole('button', { name: 'Fechar' });
    if (await fechar.isVisible().catch(() => false)) await fechar.click();
    await expect(page.getByRole('heading', { name: 'PDV', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Itens do pedido' })).toHaveCount(0);
  });
});
