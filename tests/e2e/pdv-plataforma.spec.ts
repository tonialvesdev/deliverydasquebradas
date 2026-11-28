import { abrirPdv, entrarPelaApi, iniciarSessao, pedidosDaLoja } from './ajudas';
import { expect, test } from './fixtures';

/** PDV: pedido do 99Food lançado à mão fica marcado e soma nas vendas por plataforma do CRM. */
test('pedido do 99Food lançado no PDV conta para o 99Food no CRM', async ({ page, request }, info) => {
  const sessao = await entrarPelaApi(request);
  await iniciarSessao(page, sessao);
  await abrirPdv(page);
  const cliente = `Cliente 99 ${info.project.name} ${Date.now()}`;
  await page.locator('.pdv-new-order').click();
  await page.locator('.pdv-product-card').first().click();
  await page.getByPlaceholder('Ex.: Maria Silva').fill(cliente);
  await page.locator('.pdv-fulfillment').getByRole('button', { name: 'Retirada' }).click();
  await page.getByLabel('Pedido veio de').selectOption('99food');
  await page.locator('.pdv-create-order').click();
  await expect(page.getByRole('heading', { name: 'PDV', exact: true })).toBeVisible();

  const pedidos = (await pedidosDaLoja(request, sessao)) as { customerName: string; marketplace?: string }[];
  expect(pedidos.find((pedido) => pedido.customerName === cliente)?.marketplace).toBe('99food');

  const vendas = await request.get('/api/crm/channels?dias=7', { headers: { 'x-session-token': sessao.token } });
  const corpo = (await vendas.json()) as { channels: { channel: string; orders: number }[] };
  expect(corpo.channels.find((item) => item.channel === '99food')?.orders).toBeGreaterThanOrEqual(1);
});
