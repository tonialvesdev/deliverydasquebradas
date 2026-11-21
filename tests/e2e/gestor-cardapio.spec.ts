import type { Page } from '@playwright/test';
import { abrirModulo, entrarPelaApi, iniciarSessao, type Sessao } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test gestor-cardapio
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png`, fullPage: true });
};

async function cardapioPublico(page: Page, sessao: Sessao) {
  const cabecalho = { 'x-session-token': sessao.token };
  const slug = (await (await page.request.get('/api/storefront', { headers: cabecalho })).json()).settings.slug;
  return (await (await page.request.get(`/api/storefront/public/${slug}`)).json()) as {
    products: { name: string; soldOut?: boolean }[];
  };
}

test.describe('gestor de cardápio', () => {
  test('categoria com horário, item novo, esgotar e liberar, reajuste em massa', async ({ page, request }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await abrirModulo(page, 'Cardápio');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de cardápio' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Qualidade do cardápio' })).toBeVisible();
    const sufixo = info.project.name;
    await capturar(page, `${sufixo}-1-gestor`);

    // Nova categoria só de segunda a sexta, das 11h às 15h.
    const categoria = `Almoço ${sufixo}`;
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Nova categoria' });
    await dialogo.getByLabel('Nome da categoria').fill(categoria);
    await dialogo.getByText('Dias e horário', { exact: true }).click();
    await capturar(page, `${sufixo}-2-nova-categoria`);
    await dialogo.getByRole('button', { name: 'Criar categoria' }).click();
    await expect(dialogo).toBeHidden();
    const lista = page.getByRole('complementary', { name: 'Categorias' });
    await expect(lista.getByText(categoria)).toBeVisible();
    await expect(
      lista.getByRole('listitem').filter({ hasText: categoria }).getByText('Seg a Sex · 11:00–15:00')
    ).toBeVisible();

    // Item novo dentro dela.
    await page.getByRole('button', { name: 'Item', exact: true }).click();
    const formulario = page.getByRole('complementary', { name: 'Adicionar item ao cardápio' });
    await formulario.getByPlaceholder('Ex.: Pizza Portuguesa').fill('Prato do dia');
    await formulario.getByPlaceholder('0,00').fill('29,90');
    await expect(formulario.getByRole('combobox', { name: 'Categoria' })).toHaveValue(categoria);
    await formulario.getByRole('button', { name: 'Salvar produto' }).click();
    const itens = page.getByRole('region', { name: `Itens de ${categoria}` });
    await expect(itens.getByText('Prato do dia')).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(/adicionado ao cardápio/);

    // Esgotar uma pizza à venda: continua no cardápio digital, marcada como esgotada.
    await lista.getByRole('button', { name: /^Pizzas tradicionais/ }).click();
    const pizzas = page.getByRole('region', { name: 'Itens de Pizzas tradicionais' });
    const aVenda = pizzas
      .getByRole('listitem')
      .filter({ hasNot: page.getByText(/^Pausado/) })
      .first();
    const primeiraPizza = (await aVenda.locator('.menu-item-copy strong').textContent())!.trim();
    await aVenda.getByRole('switch').check();
    await expect(page.getByRole('status')).toHaveText(`${primeiraPizza} esgotado.`, { timeout: 15_000 });
    await expect
      .poll(
        async () => (await cardapioPublico(page, sessao)).products.find((item) => item.name === primeiraPizza)?.soldOut
      )
      .toBe(true);
    await capturar(page, `${sufixo}-3-esgotado`);

    // No cardápio do cliente: aparece, com o selo, e o botão não deixa pedir.
    const slug = (
      await (await page.request.get('/api/storefront', { headers: { 'x-session-token': sessao.token } })).json()
    ).settings.slug;
    const cliente = await page.context().newPage();
    await cliente.goto(`/pedido/${slug}`);
    const cartao = cliente.getByRole('article').filter({ hasText: primeiraPizza });
    await expect(cartao.getByRole('button', { name: 'Esgotado' })).toBeDisabled();
    await capturar(cliente, `${sufixo}-3b-cardapio-cliente`);
    await cliente.close();

    // "Esgotados ou pausados" lista o que está fora de venda e libera item por item (ou todos).
    await page.getByRole('button', { name: /esgotados ou pausados/ }).click();
    const esgotados = page.getByRole('dialog', { name: 'Esgotados e pausados' });
    const linhaDaPizza = esgotados.getByRole('listitem').filter({ hasText: primeiraPizza });
    await expect(linhaDaPizza.getByText('Esgotado')).toBeVisible();
    await expect(esgotados.getByRole('button', { name: /Liberar todos os itens/ })).toBeVisible();
    await capturar(page, `${sufixo}-4-esgotados`);
    await linhaDaPizza.getByRole('button', { name: 'Liberar' }).click();
    await expect(page.getByRole('status')).toHaveText('Item à venda de novo.', { timeout: 15_000 });
    await expect(linhaDaPizza).toBeHidden();
    await esgotados.getByRole('button', { name: 'Pronto' }).click();
    await expect(esgotados).toBeHidden();

    // Arrastar pela alça muda a ordem (só no computador; no celular a ordem muda pelo menu "⋮").
    if (info.project.name === 'desktop') {
      const nomes = () => pizzas.locator('.menu-item-copy strong').allTextContents();
      const antes = await nomes();
      const linhas = pizzas.getByRole('listitem');
      await linhas.nth(1).locator('.menu-drag-handle').dragTo(linhas.nth(0));
      await expect.poll(nomes).toEqual([antes[1], antes[0], ...antes.slice(2)]);
      await expect(page.getByRole('status')).toHaveText('Ordem dos itens salva.', { timeout: 15_000 });
      // Desfaz pelo menu "⋮" (o mesmo caminho do teclado e do celular).
      await linhas
        .nth(0)
        .getByRole('button', { name: /^Ações de / })
        .click();
      await page.getByRole('menuitem', { name: 'Descer' }).click();
      await expect.poll(nomes).toEqual(antes);
    }

    // Edição em massa: +10% no item novo (29,90 → 32,89).
    await page.getByRole('button', { name: 'Edição em massa' }).click();
    const massa = page.getByRole('region', { name: 'Edição em massa' });
    await massa.getByLabel('Buscar item').fill('Prato do dia');
    await massa.getByLabel('Marcar Prato do dia').check();
    await massa.getByLabel('Valor do reajuste').fill('10');
    await capturar(page, `${sufixo}-5-massa`);
    await massa.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByRole('status')).toHaveText(/reajustado/);
    await expect(massa.getByLabel('Preço de Prato do dia')).toHaveValue('32,89');

    // Limpa: exclui a categoria (e o item) para não afetar os outros testes.
    await page.getByRole('button', { name: 'Categorias e itens' }).click();
    if (process.env.E2E_CAPTURAS) {
      await page.getByRole('button', { name: 'Ativar modo noite' }).first().click();
      await capturar(page, `${sufixo}-6-noite`);
      await page
        .getByRole('button', { name: /Ativar modo (dia|claro)/ })
        .first()
        .click();
    }
    page.once('dialog', (confirmacao) => void confirmacao.accept());
    await lista.getByRole('button', { name: `Ações da categoria ${categoria}` }).click();
    await page.getByRole('menuitem', { name: 'Excluir categoria' }).click();
    await expect(lista.getByText(categoria)).toBeHidden();
    await expect(page.getByRole('status')).toHaveText(/excluída/, { timeout: 15_000 });
  });
});
