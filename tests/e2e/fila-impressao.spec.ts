import type { Page } from '@playwright/test';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test fila-impressao
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png` });
};

test.describe('fila de impressão', () => {
  test('reimprimir e cancelar a reimpressão enquanto ela espera na fila', async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    const cabecalho = { 'x-session-token': sessao.token };
    const cliente = `Bianca ${info.project.name}-${Date.now()}`;
    // Pedido que entra em preparo: a comanda automática vai para a fila.
    const criado = await request.post('/api/storefront/orders', {
      headers: cabecalho,
      data: {
        source: 'pdv',
        status: 'preparing',
        customerName: cliente,
        customerPhone: '21999990000',
        fulfillment: 'pickup',
        items: [{ name: 'Pizza Calabresa', quantity: 1, unitPrice: 50 }],
        paymentLabel: 'Pix'
      }
    });
    expect(criado.ok()).toBeTruthy();
    const pedido = (await criado.json()) as { id: string };
    // O computador da impressora pega e imprime (aqui o teste faz o papel dele).
    const estacao = `teste-${info.project.name}`;
    for (let volta = 0; volta < 10; volta++) {
      const pego = await (
        await request.post('/api/printing/jobs/claim', { headers: cabecalho, data: { stationId: estacao } })
      ).json();
      if (!pego) break;
      await request.post(`/api/printing/jobs/${encodeURIComponent(pego.job.id)}/result`, {
        headers: cabecalho,
        data: { stationId: estacao }
      });
    }

    await iniciarSessao(page, sessao);
    await page.goto('/dashboard?tela=fila-de-impressao');
    await expect(page.getByRole('heading', { name: 'Fila de impressão' })).toBeVisible();
    const linha = page.locator('.print-queue-list li').filter({ hasText: cliente });
    await expect(linha).toContainText('Impressa');

    await linha.getByRole('button', { name: 'Reimprimir' }).click();
    await expect(linha).toContainText('Na fila');
    await capturar(page, `${info.project.name}-fila-1-reimprimindo`);

    await linha.getByRole('button', { name: 'Cancelar reimpressão' }).click();
    await expect(linha).toContainText('Impressa');
    await expect(linha).toContainText('reimpressão cancelada às');
    await expect(linha.getByRole('button', { name: 'Reimprimir' })).toBeVisible();
    await capturar(page, `${info.project.name}-fila-2-cancelada`);

    // Cancelada não sai: o computador não recebe nada deste pedido.
    const depois = await (
      await request.post('/api/printing/jobs/claim', { headers: cabecalho, data: { stationId: estacao } })
    ).json();
    expect(depois?.job?.orderId).not.toBe(pedido.id);
  });
});
