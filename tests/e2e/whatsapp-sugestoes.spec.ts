import { abrirPdv, entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

test.describe('mensagens do WhatsApp com cara de pedido', () => {
  test('não viram pedido sozinhas: o atendente registra ou dispensa no PDV', async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    const sufixo = `${info.project.name}-${Date.now()}`;
    const agora = new Date().toISOString();
    const mensagem = (id: string, contactName: string, text: string) => ({
      id: `${id}-${sufixo}`,
      businessId: 'loja',
      providerId: `${id}-${sufixo}`,
      direction: 'incoming',
      from: '5511999990000',
      to: 'business',
      contactName,
      text,
      status: 'received',
      createdAt: agora
    });
    const brincadeira = `Acho q nem anota aí faz isso kkk ${sufixo}`;
    const pedido = `Quero 2 pizzas calabresa pra entrega ${sufixo}`;
    // A lista de mensagens do WhatsApp vem daqui (sem número conectado no ambiente de teste).
    await page.route('**/api/whatsapp/messages', (route) =>
      route.fulfill({
        json: [mensagem('brincadeira', 'Amigo', brincadeira), mensagem('pedido', 'Cliente Teste', pedido)]
      })
    );
    await abrirPdv(page);

    const sugestoes = page.getByRole('region', { name: 'Possíveis pedidos no WhatsApp' });
    await expect(sugestoes).toContainText('2 possíveis pedidos no WhatsApp');
    await expect(sugestoes).toContainText(brincadeira);
    // Nada entrou no quadro sozinho.
    await expect(page.locator('.pdv-order-card, .pdv-card').filter({ hasText: sufixo })).toHaveCount(0);

    await sugestoes.getByRole('button', { name: 'Não é pedido: mensagem de Amigo' }).click();
    await expect(sugestoes).not.toContainText(brincadeira);
    await expect(sugestoes).toContainText('Possível pedido no WhatsApp');

    await sugestoes.getByRole('button', { name: 'Registrar como pedido a mensagem de Cliente Teste' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /do WhatsApp registrado/ })
        .first()
    ).toBeVisible({
      timeout: 15_000
    });
    await expect(sugestoes).toBeHidden();
    await expect(page.getByText(pedido).first()).toBeVisible();
  });
});
