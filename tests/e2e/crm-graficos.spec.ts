import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

/** CRM → Clientes → Quadro por etapa: a pizza das etapas e as barras de som dos dias sem pedir. */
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
    notes: ''
  }))
);

for (const tema of ['light', 'dark'] as const) {
  test(`gráficos do CRM: pizza por etapa e barras de som (${tema})`, async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    await page.route('**/api/crm/customers', (route) => route.fulfill({ json: clientes }));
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
    // Espera os "LEDs" acabarem de acender.
    await page.waitForTimeout(1200);
    if (process.env.E2E_CAPTURAS)
      await page
        .locator('.crm-charts')
        .screenshot({ path: `${process.env.E2E_CAPTURAS}/${info.project.name}-${tema}-crm-graficos.png` });
  });
}
