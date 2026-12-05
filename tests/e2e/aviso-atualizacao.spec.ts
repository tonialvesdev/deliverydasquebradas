import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Aviso "Tem uma versão nova do app" dentro do app Android: simula o Capacitor (com ou sem o plugin que informa a
 * versão instalada) e o versao.json publicado junto do .apk.
 */
async function abrirNoApp(page: Page, { instalada, publicada }: { instalada: number | null; publicada: object }) {
  await page.route('**/downloads/cliente/versao.json', (rota) =>
    rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(publicada) })
  );
  await page.addInitScript((codigo) => {
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      Plugins:
        codigo === null ? {} : { App: { getInfo: async () => ({ version: `1.0.${codigo}`, build: String(codigo) }) } }
    };
  }, instalada);
  await page.goto('/pedir');
}

test.describe('aviso de versão nova do app do cliente', () => {
  test('app novo desatualizado: aviso com Atualizar, e "Agora não" esconde até o dia seguinte', async ({ page }) => {
    await abrirNoApp(page, { instalada: 4, publicada: { versao: '1.0.4', codigo: 5, minimo: 0 } });
    const aviso = page.getByRole('dialog', { name: 'Tem uma versão nova do app' });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole('link', { name: 'Atualizar' })).toHaveAttribute(
      'href',
      '/downloads/cliente/cliente-ddq.apk'
    );
    await aviso.getByRole('button', { name: 'Agora não' }).click();
    await expect(aviso).toBeHidden();
    await page.reload();
    await expect(page.getByRole('dialog', { name: 'Tem uma versão nova do app' })).toBeHidden();
  });

  test('app antigo (sem o plugin de versão): mostra o endereço para abrir no navegador', async ({ page }) => {
    await abrirNoApp(page, { instalada: null, publicada: { versao: '1.0.3', codigo: 4, minimo: 0 } });
    const aviso = page.getByRole('dialog', { name: 'Tem uma versão nova do app' });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByText(/\/downloads\/cliente\/cliente-ddq\.apk/)).toBeVisible();
    await expect(aviso.getByRole('button', { name: 'Copiar o endereço' })).toBeVisible();
  });

  test('atualização obrigatória: bloqueia sem "Agora não"', async ({ page }) => {
    await abrirNoApp(page, { instalada: 4, publicada: { versao: '1.0.5', codigo: 6, minimo: 6 } });
    const aviso = page.getByRole('alertdialog', { name: 'Atualize o app para continuar' });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole('button', { name: 'Agora não' })).toHaveCount(0);
  });

  test('app em dia ou navegador comum: sem aviso', async ({ page }) => {
    await abrirNoApp(page, { instalada: 5, publicada: { versao: '1.0.4', codigo: 5, minimo: 0 } });
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('.aa')).toHaveCount(0);
  });
});
