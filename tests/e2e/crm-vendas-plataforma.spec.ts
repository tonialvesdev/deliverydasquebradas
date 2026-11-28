import { entrarPelaApi, iniciarSessao, pedidosDaLoja } from './ajudas';
import { expect, test } from './fixtures';

/** Vendas do 99Food lançadas no CRM: somam no gráfico e não viram comanda. */
for (const tema of ['light', 'dark'] as const) {
  test(`lançar vendas do 99Food só alimenta o CRM (${tema})`, async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    const comandasAntes = (await pedidosDaLoja(request, sessao)).length;
    await page.goto('/dashboard?tela=clientes');
    await page.getByRole('tab', { name: 'Quadro por etapa' }).click();

    const plataformas = page.locator('figure.crm-plataformas');
    await plataformas.getByRole('button', { name: 'Lançar vendas do 99Food ou iFood' }).click();
    const form = page.getByRole('region', { name: 'Lançar vendas do 99Food ou iFood' });
    await expect(form.getByLabel('Plataforma')).toHaveValue('99food');
    await form.getByLabel('Pedidos').fill('7');
    await form.getByLabel('Valor vendido').fill('315,40');
    await form.getByRole('button', { name: 'Lançar', exact: true }).click();
    await expect(form.getByRole('status')).toContainText('7 pedidos do 99Food');
    await expect(plataformas.locator('.crm-plataformas-bars li', { hasText: '99Food' })).toContainText('7 pedidos');

    if (process.env.E2E_CAPTURAS)
      await plataformas.screenshot({
        path: `${process.env.E2E_CAPTURAS}/${info.project.name}-${tema}-crm-lancar-99food.png`
      });

    // Nenhuma comanda nova: o PDV, a cozinha e a impressora não veem esta venda.
    expect((await pedidosDaLoja(request, sessao)).length).toBe(comandasAntes);

    // Apagar tira da soma.
    await form
      .locator('.crm-lancar-lista li', { hasText: '7 pedidos' })
      .first()
      .getByRole('button', { name: 'Apagar' })
      .click();
    await expect(form.getByRole('status')).toContainText('Lançamento apagado');
  });
}
