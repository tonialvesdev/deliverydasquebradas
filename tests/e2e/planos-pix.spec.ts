import type { Page } from '@playwright/test';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// "Pagar agora" na tela de planos: Pix do plano (Mercado Pago do Delivery das Quebradas) simulado na rede.
// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test planos-pix
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png` });
};

const QR =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAAAAADhZOFXAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==';

for (const tema of ['light', 'dark'] as const) {
  test(`gera o Pix, mostra o QR Code e confirma o pagamento sozinho (${tema})`, async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    let pago = false;
    const pix = (status: string) => ({
      id: 'pix-1',
      planId: 'crm',
      amountCents: 16990,
      qrCode: '00020126580014br.gov.bcb.pix0136exemplo-de-codigo-pix-copia-e-cola5204000053039865406169.90',
      qrCodeBase64: QR,
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      status,
      periodEndsAt: status === 'paid' ? '2026-12-27T15:00:00.000Z' : undefined
    });
    await page.route('**/api/billing/status', (route) => route.fulfill({ json: { automatic: false, pix: true } }));
    await page.route('**/api/billing/pix', (route) => route.fulfill({ status: 201, json: pix('pending') }));
    await page.route('**/api/billing/pix/pix-1', (route) => route.fulfill({ json: pix(pago ? 'paid' : 'pending') }));

    await page.goto('/planos');
    await page.locator('.pricing-card').nth(1).getByRole('button').click();
    const janela = page.getByRole('dialog');
    // Plano do sistema passa pela escolha, onde fica o cupom de desconto (mesmo sem o cartão ligado).
    await expect(janela.getByLabel('Cupom de desconto')).toBeVisible();
    await janela.getByRole('button', { name: 'Gerar o Pix' }).click();
    await expect(janela.getByRole('img', { name: 'QR Code do Pix' })).toBeVisible();
    await expect(janela.getByText('Aguardando o pagamento')).toBeVisible();
    await expect(janela.locator('textarea')).toHaveValue(/br\.gov\.bcb\.pix/);
    await capturar(page, `${info.project.name}-${tema}-pix-1-aguardando`);

    pago = true;
    await expect(janela.getByText('Pagamento confirmado!')).toBeVisible({ timeout: 8000 });
    await expect(janela.getByText(/liberado até 27\/12\/2026/)).toBeVisible();
    await capturar(page, `${info.project.name}-${tema}-pix-2-pago`);
    await janela.getByRole('button', { name: 'Pronto' }).click();
    await expect(janela).toHaveCount(0);
  });
}

test('Essencial: a caixa inclui o Pixel da Meta no mesmo Pix', async ({ page, request }, info) => {
  const sessao = await entrarPelaApi(request);
  await iniciarSessao(page, sessao);
  let pedido: { planId?: string; withPixel?: boolean } = {};
  await page.route('**/api/billing/status', (route) => route.fulfill({ json: { automatic: false, pix: true } }));
  await page.route('**/api/billing/pix', (route) => {
    pedido = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      json: {
        id: 'pix-2',
        planId: 'essential',
        withPixel: pedido.withPixel,
        amountCents: pedido.withPixel ? 12990 : 9990,
        qrCode: '00020126580014br.gov.bcb.pix0136exemplo',
        qrCodeBase64: QR,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        status: 'pending'
      }
    });
  });
  await page.route('**/api/billing/pix/pix-2', (route) =>
    route.fulfill({
      json: {
        id: 'pix-2',
        planId: 'essential',
        withPixel: true,
        amountCents: 12990,
        qrCode: 'x',
        qrCodeBase64: QR,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        status: 'paid',
        periodEndsAt: '2026-12-28T15:00:00.000Z'
      }
    })
  );

  await page.goto('/planos');
  await page.locator('.pricing-card').nth(0).getByRole('button').click();
  const janela = page.getByRole('dialog');
  const caixa = janela.getByRole('checkbox', { name: /Pixel da Meta/ });
  await expect(caixa).not.toBeChecked();
  await expect(janela.getByText('Total do Pix: R$ 99,90')).toBeVisible();
  await caixa.check();
  await expect(janela.getByText('Total do Pix: R$ 129,90')).toBeVisible();
  await capturar(page, `${info.project.name}-pix-pixel-caixa`);
  await janela.getByRole('button', { name: 'Gerar o Pix' }).click();
  await expect(janela.getByText('Pagamento confirmado!')).toBeVisible({ timeout: 8000 });
  expect(pedido).toEqual({ planId: 'essential', withPixel: true });
  await expect(janela.getByText(/O plano Essencial e o Pixel da Meta estão liberados até 28\/12\/2026/)).toBeVisible();
});

test('Integrações: sem o Pixel no plano, mostra como liberar', async ({ page, request }) => {
  const sessao = await entrarPelaApi(request);
  await iniciarSessao(page, sessao);
  await page.route(/\/api\/(access|dashboard)(\?.*)?$/, async (route) => {
    const resposta = await route.fetch();
    const corpo = await resposta.json();
    if (!corpo.access) return route.fulfill({ response: resposta });
    corpo.access.features = ['operations'];
    corpo.access.plan = 'essential';
    corpo.access.planStatus = 'active';
    return route.fulfill({ response: resposta, json: corpo });
  });
  await page.goto('/dashboard?tela=integracoes');
  await expect(page.getByText('O Pixel da Meta não está no seu plano.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver planos e o Pixel' })).toHaveAttribute('href', '/planos');
});

test('cartão de crédito: escolhe, vai ao Mercado Pago e volta com o plano liberado', async ({
  page,
  request
}, info) => {
  const sessao = await entrarPelaApi(request);
  await iniciarSessao(page, sessao);
  let pedido: { planId?: string; withPixel?: boolean; payerEmail?: string } = {};
  await page.route('**/api/billing/status', (route) =>
    route.fulfill({ json: { automatic: false, pix: true, card: true } })
  );
  await page.route('**/api/billing/card', (route) => {
    pedido = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      json: {
        id: 'cartao-1',
        planId: 'crm',
        amountCents: 16990,
        status: 'pending',
        initPoint: 'https://www.mercadopago.com.br/subscriptions/checkout?preapproval_id=pre-1'
      }
    });
  });
  await page.route('https://www.mercadopago.com.br/**', (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<h1>Página do Mercado Pago</h1>' })
  );
  await page.route('**/api/billing/card/cartao-1', (route) =>
    route.fulfill({
      json: {
        id: 'cartao-1',
        planId: 'crm',
        amountCents: 16990,
        status: 'authorized',
        periodEndsAt: '2026-12-28T15:00:00.000Z'
      }
    })
  );

  await page.goto('/planos');
  await page.locator('.pricing-card').nth(1).getByRole('button').click();
  const janela = page.getByRole('dialog');
  await janela.getByRole('radio', { name: /Cartão de crédito/ }).check();
  await expect(janela.getByText('Cobrança por mês: R$ 169,90')).toBeVisible();
  const email = janela.getByLabel('E-mail da sua conta do Mercado Pago');
  await email.fill('ana@mercadopago.com');
  await capturar(page, `${info.project.name}-cartao-1-escolha`);
  await janela.getByRole('button', { name: 'Pôr o cartão no Mercado Pago' }).click();
  await expect(page.getByRole('heading', { name: 'Página do Mercado Pago' })).toBeVisible();
  expect(pedido).toEqual({ planId: 'crm', withPixel: false, payerEmail: 'ana@mercadopago.com' });

  // Volta do Mercado Pago.
  await page.goto('/planos?cartao=cartao-1');
  const volta = page.getByRole('dialog');
  await expect(volta.getByText(/Cartão aprovado! O plano CRM está liberado até 28\/12\/2026/)).toBeVisible();
  await capturar(page, `${info.project.name}-cartao-2-aprovado`);
  await volta.getByRole('button', { name: 'Pronto' }).click();
  await expect(volta).toHaveCount(0);
});
