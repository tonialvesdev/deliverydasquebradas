import type { Page } from '@playwright/test';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// "Pagar agora" na tela de planos: Pix do plano (Mercado Pago do MaisPedidos) simulado na rede.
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
