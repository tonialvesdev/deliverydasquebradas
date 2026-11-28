import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

/**
 * CRM → Clientes → Quadro por etapa: vendas por plataforma, filtro pela origem, a pizza das etapas e as
 * barras de som dos dias sem pedir.
 */
const etapas = [
  ['first', 6, 3],
  ['recurring', 14, 10],
  ['recovered', 3, 5],
  ['at_risk', 9, 40],
  ['inactive', 8, 120]
] as const;
const clientes = etapas.flatMap(([stage, quantos, dias], grupo) =>
  Array.from({ length: quantos }, (_, i) => ({
    id: `c-${grupo}-${i}`,
    name: `Cliente ${grupo}-${i}`,
    phone: `2199900${grupo}${String(i).padStart(3, '0')}`,
    totalOrders: stage === 'first' ? 1 : 3,
    totalSpent: 120,
    averageTicket: 40,
    firstOrderAt: '2026-06-01T12:00:00.000Z',
    lastOrderAt: '2026-11-01T12:00:00.000Z',
    stage,
    daysSinceLast: dias + (i % 4) * 4,
    tags: [],
    notes: '',
    channels: grupo === 0 ? ['instagram', 'site'] : grupo === 1 ? ['facebook'] : ['site', 'pdv']
  }))
);
const vendas = {
  days: 30,
  socialTracking: true,
  channels: [
    { channel: 'instagram', orders: 18, revenue: 1420.5 },
    { channel: 'facebook', orders: 6, revenue: 380 },
    { channel: 'site', orders: 40, revenue: 2890.9 },
    { channel: 'pdv', orders: 12, revenue: 610 },
    { channel: 'ifood', orders: 55, revenue: 4120.3 },
    { channel: '99food', orders: 9, revenue: 512 }
  ]
};

for (const tema of ['light', 'dark'] as const) {
  test(`gráficos do CRM: plataformas, origem, pizza por etapa e barras de som (${tema})`, async ({
    page,
    request
  }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    await page.route('**/api/crm/customers', (route) => route.fulfill({ json: clientes }));
    await page.route('**/api/crm/channels?**', (route) => route.fulfill({ json: vendas }));
    await page.goto('/dashboard?tela=clientes');
    await page.getByRole('tab', { name: 'Quadro por etapa' }).click();

    const pizza = page.locator('figure.crm-pizza');
    await expect(pizza.getByText('Clientes por etapa')).toBeVisible();
    await expect(pizza.locator('.crm-pizza-number')).toHaveText('40');
    await expect(pizza.locator('.crm-pizza-slice')).toHaveCount(5);
    await expect(pizza.locator('li', { hasText: 'Recorrente' })).toContainText('1435%');
    // Escolher uma fatia (mouse ou teclado) mostra o número dela no meio.
    await pizza.locator('.crm-pizza-slice.is-at_risk').focus();
    await expect(pizza.locator('.crm-pizza-number')).toHaveText('9');

    const som = page.locator('figure.crm-som');
    await expect(som.locator('.crm-som-col')).toHaveCount(7);
    await expect(som.locator('.crm-som-col').first()).toHaveAttribute('title', 'Até 7 dias: 5 clientes');

    // Vendas por plataforma: iFood e 99Food somados mesmo sem o telefone do cliente.
    const plataformas = page.locator('figure.crm-plataformas');
    await expect(plataformas.locator('li', { hasText: 'iFood' })).toContainText('55 pedidos');
    await expect(plataformas.locator('li', { hasText: '99Food' })).toContainText('R$ 512,00');
    await expect(plataformas.getByText('nos últimos 30 dias')).toBeVisible();

    // Filtro pela origem: só quem pediu pelo Instagram (com o Pixel no plano).
    const origem = page.getByRole('group', { name: 'Filtrar clientes pela origem dos pedidos' });
    await origem.getByRole('button', { name: 'Instagram' }).click();
    await expect(pizza.locator('.crm-pizza-number')).toHaveText('6');
    await expect(page.locator('.crm-card')).toHaveCount(6);
    await origem.getByRole('button', { name: 'Todas as origens' }).click();
    await expect(pizza.locator('.crm-pizza-number')).toHaveText('40');

    // Espera os "LEDs" e as barras acabarem de acender.
    await page.waitForTimeout(1200);
    if (process.env.E2E_CAPTURAS) {
      await plataformas.screenshot({
        path: `${process.env.E2E_CAPTURAS}/${info.project.name}-${tema}-crm-plataformas.png`
      });
      await page
        .locator('.crm-charts')
        .screenshot({ path: `${process.env.E2E_CAPTURAS}/${info.project.name}-${tema}-crm-graficos.png` });
    }
  });

  test(`vendas por plataforma sem o Pixel: sem Instagram e Facebook (${tema})`, async ({ page, request }) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    await page.route('**/api/crm/customers', (route) => route.fulfill({ json: clientes.slice(14) }));
    await page.route('**/api/crm/channels?**', (route) =>
      route.fulfill({
        json: { days: 30, socialTracking: false, channels: [{ channel: 'site', orders: 3, revenue: 90 }] }
      })
    );
    await page.goto('/dashboard?tela=clientes');
    await page.getByRole('tab', { name: 'Quadro por etapa' }).click();
    const plataformas = page.locator('figure.crm-plataformas');
    await expect(plataformas.getByText(/Com o Pixel da Meta no plano/)).toBeVisible();
    await expect(plataformas.getByText(/com os números do relatório do app/)).toBeVisible();
    const origem = page.getByRole('group', { name: 'Filtrar clientes pela origem dos pedidos' });
    await expect(origem.getByRole('button', { name: 'Balcão e telefone' })).toBeVisible();
    await expect(origem.getByRole('button', { name: 'Instagram' })).toHaveCount(0);
  });
}
