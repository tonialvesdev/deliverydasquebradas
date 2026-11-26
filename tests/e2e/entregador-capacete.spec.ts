import type { Page } from '@playwright/test';
import { abrirPdv, entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test entregador-capacete
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png` });
};

test.describe('capacete na comanda de entrega', () => {
  test('escolhe o entregador pela comanda e avisa o que aconteceu com o WhatsApp', async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    const cabecalho = { 'x-session-token': sessao.token };
    const sufixo = `${info.project.name}-${Date.now()}`;
    const entregador = `Leandro ${sufixo}`;
    const cliente = `Victória ${sufixo}`;
    await request.post('/api/couriers', {
      headers: cabecalho,
      data: { name: entregador, phone: '21988887777', vehicle: 'moto', paymentPerDelivery: 5, active: true }
    });
    await request.post('/api/storefront/orders', {
      headers: cabecalho,
      data: {
        source: 'pdv',
        status: 'waiting',
        customerName: cliente,
        customerPhone: '22988723185',
        fulfillment: 'delivery',
        addressText: 'Rua Dom Maurício, 95 · Curicica',
        items: [{ name: 'Açaí 700 ml', quantity: 1, unitPrice: 36 }],
        deliveryFee: 0,
        paymentLabel: 'Pix'
      }
    });
    await iniciarSessao(page, sessao);
    await abrirPdv(page);

    const comanda = page.locator('.pdv-order').filter({ hasText: cliente });
    await comanda.getByRole('button', { name: 'Escolher o entregador' }).click();
    const lista = page.getByRole('menu', { name: 'Entregador do pedido' });
    await expect(lista).toBeVisible();
    await capturar(page, `${info.project.name}-capacete-1-lista`);
    await lista.getByRole('menuitemradio', { name: new RegExp(entregador) }).click();
    // Sem WhatsApp conectado no ambiente de teste: o PDV diz o que fazer, e o entregador fica no pedido.
    await expect(lista.getByRole('status')).toContainText('Conecte o WhatsApp da loja');
    await capturar(page, `${info.project.name}-capacete-2-aviso`);
    await expect(comanda.getByRole('button', { name: new RegExp(`Entregador: ${entregador}`) })).toBeVisible();
    // Clicar no capacete e na lista não abre o pedido: o quadro continua na tela.
    await page.keyboard.press('Escape');
    await expect(lista).toBeHidden();
    await expect(comanda).toBeVisible();
    await capturar(page, `${info.project.name}-capacete-3-cartao`);
  });
});
