import {
  abrirGestor,
  cartaoDoPedido,
  colunaDaEtapa,
  entrarPelaApi,
  iniciarSessao,
  irParaEtapa,
  lojaDemo,
  type Sessao
} from './ajudas';
import { expect, test } from './fixtures';

/** "Limpar" a coluna de finalizados: some do quadro, mas o pedido continua gravado (CRM, relatórios, caixa). */
let sessao: Sessao;

test('limpar finalizados tira os pedidos do quadro sem apagar', async ({ page, request }) => {
  sessao = await entrarPelaApi(request);
  const loja = await lojaDemo(request, sessao);
  const cabecalho = { 'x-session-token': sessao.token };
  const cliente = `Limpeza ${Date.now()}`;
  const criado = await request.post('/api/storefront/orders', {
    headers: cabecalho,
    data: {
      customerName: cliente,
      customerPhone: '21988887777',
      fulfillment: 'pickup',
      status: 'preparing',
      items: [{ productId: loja.produto.id, name: loja.produto.name, quantity: 1, unitPrice: loja.produto.price }],
      deliveryFee: 0,
      paymentLabel: 'Dinheiro'
    }
  });
  expect(criado.ok()).toBeTruthy();
  const pedido = (await criado.json()) as { id: string };
  await request.patch(`/api/storefront/orders/${pedido.id}`, { headers: cabecalho, data: { status: 'finished' } });

  await iniciarSessao(page, sessao);
  await abrirGestor(page);
  await irParaEtapa(page, 'finished');
  await expect(cartaoDoPedido(page, cliente)).toBeVisible();

  const coluna = colunaDaEtapa(page, 'finished');
  const limpar = coluna.getByRole('button', { name: 'Limpar' });
  await expect(limpar).toHaveAttribute('title', /continuam no histórico/);
  await limpar.click();
  await coluna.getByRole('button', { name: 'Confirmar' }).click();
  await expect(cartaoDoPedido(page, cliente)).toHaveCount(0);

  // O pedido continua no servidor, só marcado como limpo do quadro.
  const pedidos = (await (await request.get('/api/storefront/orders', { headers: cabecalho })).json()) as {
    id: string;
    status: string;
    boardClearedAt?: string;
  }[];
  const gravado = pedidos.find((item) => item.id === pedido.id);
  expect(gravado?.status).toBe('finished');
  expect(gravado?.boardClearedAt).toBeTruthy();

  // Depois de recarregar, continua fora do quadro; a busca ainda acha.
  await page.reload();
  await irParaEtapa(page, 'finished');
  await expect(cartaoDoPedido(page, cliente)).toHaveCount(0);
});
