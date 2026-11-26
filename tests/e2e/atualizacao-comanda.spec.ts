import type { Page } from '@playwright/test';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// Comanda da atualização do app desktop. O navegador faz o papel do app: a ponte "maispedidoDesktop"
// é simulada e o teste manda cada etapa (baixando, instalando, pronto, erro), no modo claro e no noite.
// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test atualizacao-comanda
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (!pasta) return;
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${pasta}/${nome}.png` });
};

type Estado = Record<string, unknown>;
const enviar = (page: Page, estado: Estado) =>
  page.evaluate((novo) => (window as unknown as { __atualizacao: (e: unknown) => void }).__atualizacao(novo), estado);

for (const tema of ['light', 'dark'] as const) {
  test(`comanda da atualização no modo ${tema === 'light' ? 'claro' : 'noite'}`, async ({ page, request }, info) => {
    await page.addInitScript(() => {
      const ouvintes: ((estado: unknown) => void)[] = [];
      (window as unknown as { __atualizacao: (e: unknown) => void }).__atualizacao = (estado) =>
        ouvintes.forEach((ouvir) => ouvir(estado));
      (window as unknown as { maispedidoDesktop: unknown }).maispedidoDesktop = {
        avisarTema: () => undefined,
        atualizacao: {
          estado: () => Promise.resolve(null),
          aoMudar: (ouvir: (estado: unknown) => void) => {
            ouvintes.push(ouvir);
            return () => undefined;
          }
        }
      };
    });
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    await page.goto('/dashboard');
    await expect(page.locator('html')).toHaveAttribute('data-theme', tema);
    const nome = `${info.project.name}-${tema}`;

    // Sem atualização, nada aparece.
    const comanda = page.getByRole('dialog', { name: 'Versão 0.4.16' });
    await expect(comanda).toHaveCount(0);

    const total = 92.4 * 1024 * 1024;
    await enviar(page, { phase: 'downloading', version: '0.4.16', current: '0.4.15', percent: 0 });
    await expect(comanda).toBeVisible();
    await expect(comanda).toContainText('Você está na 0.4.15');
    await enviar(page, {
      phase: 'downloading',
      version: '0.4.16',
      current: '0.4.15',
      percent: 45.3,
      transferred: total * 0.453,
      total
    });
    await expect(comanda.getByRole('listitem').first()).toContainText('45%');
    await expect(comanda).toContainText('41,9 de 92,4 MB');
    await expect(comanda.getByRole('status')).toHaveText('Baixando a versão nova…');
    await capturar(page, `${nome}-atualizacao-1-baixando`);

    await enviar(page, {
      phase: 'installing',
      version: '0.4.16',
      current: '0.4.15',
      percent: 100,
      transferred: total,
      total
    });
    await expect(comanda.getByRole('status')).toHaveText('Instalando. O app fecha e abre sozinho.');
    await expect(comanda.getByRole('listitem').first().getByLabel('feito')).toBeVisible();
    await capturar(page, `${nome}-atualizacao-2-instalando`);

    // Ao abrir de novo já na versão nova: tudo marcado, e a comanda sai sozinha.
    await enviar(page, { phase: 'done', version: '0.4.16', current: '0.4.15' });
    await expect(comanda.getByLabel('feito')).toHaveCount(3);
    await expect(comanda.getByRole('status')).toContainText('Pronto!');
    await capturar(page, `${nome}-atualizacao-3-pronto`);
    await expect(comanda).toHaveCount(0, { timeout: 6000 });

    // Erro no download: a comanda explica e o botão devolve o sistema.
    await enviar(page, {
      phase: 'error',
      version: '0.4.16',
      current: '0.4.15',
      message: 'Não foi possível baixar a atualização. Confira a internet.'
    });
    const erro = page.getByRole('alertdialog', { name: 'Versão 0.4.16' });
    await expect(erro).toContainText('Confira a internet');
    await expect(erro.getByRole('listitem').first()).toContainText('parou');
    await expect(erro.getByRole('button', { name: 'Continuar usando' })).toBeFocused();
    await capturar(page, `${nome}-atualizacao-4-erro`);
    await erro.getByRole('button', { name: 'Continuar usando' }).click();
    await expect(erro).toHaveCount(0);
  });
}
