import type { Page } from '@playwright/test';
import { abrirModulo, entrarPelaApi, iniciarSessao, lojaDemo } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test automacoes
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png`, fullPage: true });
};

test.describe('automações no WhatsApp', () => {
  test('liga uma automação, salva e o cardápio pede o consentimento para ofertas', async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    const loja = await lojaDemo(request, sessao);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    // Automações, campanhas e carrinhos abandonados ficam juntos em "Mensagens para clientes".
    await abrirModulo(page, 'Mensagens para clientes');
    await expect(page.getByRole('heading', { level: 1, name: 'Mensagens para clientes' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Automáticas' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('checkbox', { name: /Carrinho abandonado/ })).not.toBeChecked();
    await capturar(page, `${info.project.name}-automacoes`);

    // Clica no nome da automação, como uma pessoa faria (o rótulo liga e desliga).
    const sumido = page.getByRole('checkbox', { name: /Cliente sumido/ });
    const alternar = async () => {
      await page.getByText('Cliente sumido', { exact: true }).click();
      await page.getByRole('button', { name: 'Salvar automações' }).click();
      await expect(page.getByRole('status')).toHaveText(/Automações salvas/);
    };
    await alternar();
    await expect(sumido).toBeChecked();
    // Continua ligada depois de recarregar (veio do servidor, não só da tela). Recarregar mantém a
    // pessoa na mesma tela, que agora tem endereço próprio: não é preciso abrir o módulo de novo.
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard\?tela=mensagens-para-clientes$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Mensagens para clientes' })).toBeVisible();
    await expect(sumido).toBeChecked();
    // Desliga de novo para não afetar outros testes.
    await alternar();
    await expect(sumido).not.toBeChecked();

    // No cardápio: a caixinha de ofertas existe e começa desmarcada.
    await page.goto(`/pedido/${loja.slug}`);
    await page
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { level: 2, name: loja.produto.name }) })
      .getByRole('button', { name: 'Adicionar', exact: true })
      .click();
    await page.getByRole('button', { name: /Ver carrinho/ }).click();
    await page.getByRole('dialog', { name: 'Carrinho' }).getByRole('button', { name: 'Continuar' }).click();
    const ofertas = page.getByRole('checkbox', { name: /Quero receber ofertas/ });
    await expect(ofertas).toBeVisible();
    await expect(ofertas).not.toBeChecked();
    await ofertas.scrollIntoViewIfNeeded();
    await capturar(page, `${info.project.name}-consentimento`);
  });
});
