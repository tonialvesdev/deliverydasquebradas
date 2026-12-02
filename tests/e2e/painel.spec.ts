import { abrirModulo, DEMO } from './ajudas';
import { expect, test } from './fixtures';

test.describe('painel', () => {
  test('login com a conta demo, navegação entre módulos e tema claro/escuro', async ({ page }) => {
    // Começa no tema claro, para o teste não depender do tema do sistema.
    await page.addInitScript(() => {
      try {
        if (!window.localStorage.getItem('deliverydq-theme')) window.localStorage.setItem('deliverydq-theme', 'light');
      } catch {
        /* sem armazenamento */
      }
    });

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Entre na sua conta.' })).toBeVisible();
    await page.getByLabel('Email').fill(DEMO.email);
    await page.locator('input[name="password"]').fill(DEMO.password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();

    // Depois do login, o painel abre nos pedidos.
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();

    // Pedidos → Entregadores
    await abrirModulo(page, 'Entregadores');
    await expect(page.getByRole('heading', { level: 1, name: 'Entregadores' })).toBeVisible();

    // Entregadores → ‹ Início (volta aos pedidos) → Pedidos
    await page.getByRole('button', { name: '‹ Início' }).first().dispatchEvent('click');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
    await abrirModulo(page, 'Gestor de pedidos');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
    // Cada tela tem o seu endereço e o seu título de aba.
    await expect(page).toHaveURL(/\/dashboard\?tela=pdv$/);
    await expect(page).toHaveTitle('Gestor de pedidos · Delivery das Quebradas');

    // O botão Voltar do navegador retorna à tela anterior do painel, em vez de sair dele.
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();

    // Tema claro → escuro → claro, e o escolhido sobrevive a um recarregamento.
    const tema = () => page.evaluate(() => document.documentElement.dataset.theme);
    expect(await tema()).toBe('light');
    await page.getByRole('button', { name: 'Ativar modo noite' }).first().click();
    await expect.poll(tema).toBe('dark');
    // Recarregar mantém a tela em que a pessoa estava (antes voltava para o Início).
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
    expect(await tema()).toBe('dark');
    await page.getByRole('button', { name: 'Ativar modo claro' }).first().click();
    await expect.poll(tema).toBe('light');
  });

  test('senha errada mostra o aviso e não entra', async ({ page, errosDoNavegador }) => {
    // O 401 do servidor aparece no console como falha de recurso: é o esperado aqui.
    errosDoNavegador.ignorar(/status of 401/);
    await page.goto('/login');
    await page.getByLabel('Email').fill(DEMO.email);
    await page.locator('input[name="password"]').fill('senha-errada-123');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});
