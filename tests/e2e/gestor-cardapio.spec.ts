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

test.describe('cardápio', () => {
  test('categoria com horário, item novo, esgotar e liberar, ordem e reajuste em massa', async ({
    page,
    request
  }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await abrirModulo(page, 'Cardápio');
    await expect(page.getByRole('heading', { level: 1, name: 'Cardápio' })).toBeVisible();
    const aviso = page.locator('.cardapio-aviso');
    const sufixo = info.project.name;
    await capturar(page, `${sufixo}-1-cardapio`);

    // Nova categoria só de segunda a sexta, das 11h às 15h.
    const categoria = `Almoço ${sufixo}`;
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Nova categoria' });
    await dialogo.getByLabel('Nome da categoria').fill(categoria);
    await dialogo.getByText('Dias e horário', { exact: true }).click();
    await dialogo.getByRole('button', { name: 'Criar categoria' }).click();
    await expect(dialogo).toBeHidden();
    const lista = page.getByRole('complementary', { name: 'Categorias' });
    const botaoDaCategoria = lista.getByRole('button', { name: new RegExp(`^${categoria}`) });
    await expect(botaoDaCategoria).toContainText('Seg a Sex · 11:00–15:00');

    // Item novo dentro dela (a categoria criada já fica aberta).
    await page.getByRole('button', { name: 'Novo item aqui' }).click();
    const formulario = page.getByRole('dialog', { name: 'Adicionar item' });
    await formulario.getByPlaceholder('Ex.: X-Salada').fill('Prato do dia');
    await formulario.getByPlaceholder('0,00').fill('29,90');
    await expect(formulario.getByRole('combobox', { name: 'Categoria' })).toHaveValue(categoria);
    await formulario.getByRole('button', { name: 'Salvar produto' }).click();
    const itens = page.getByRole('region', { name: `Itens de ${categoria}` });
    await expect(itens.getByText('Prato do dia')).toBeVisible();
    await expect(aviso).toHaveText(/adicionado ao cardápio/);

    // Esgotar uma pizza à venda pelo selo da situação: continua na vitrine, marcada como esgotada.
    await lista.getByRole('button', { name: /^Pizzas tradicionais/ }).click();
    const pizzas = page.getByRole('region', { name: 'Itens de Pizzas tradicionais' });
    const aVenda = pizzas
      .getByRole('row')
      .filter({ has: page.getByRole('button', { name: 'À venda' }) })
      .first();
    const primeiraPizza = (await aVenda.locator('.cardapio-item strong').textContent())!.trim();
    await aVenda.getByRole('button', { name: 'À venda' }).click();
    await expect(aviso).toHaveText(`${primeiraPizza} esgotado.`, { timeout: 15_000 });
    await expect
      .poll(
        async () => (await cardapioPublico(page, sessao)).products.find((item) => item.name === primeiraPizza)?.soldOut
      )
      .toBe(true);

    // Na vitrine: aparece, com o selo, e o botão não deixa pedir.
    const slug = (
      await (await page.request.get('/api/storefront', { headers: { 'x-session-token': sessao.token } })).json()
    ).settings.slug;
    const cliente = await page.context().newPage();
    await cliente.goto(`/pedido/${slug}`);
    const cartao = cliente.getByRole('article').filter({ hasText: primeiraPizza });
    await expect(cartao.getByRole('button', { name: 'Esgotado' })).toBeDisabled();
    await cliente.close();

    // O filtro "Esgotados" mostra o que está fora de venda; um toque no selo põe à venda de novo.
    await pizzas.getByRole('combobox').selectOption('esgotado');
    const linhaDaPizza = pizzas.getByRole('row').filter({ hasText: primeiraPizza });
    await linhaDaPizza.getByRole('button', { name: 'Esgotado' }).click();
    await expect(aviso).toHaveText(`${primeiraPizza} à venda de novo.`, { timeout: 15_000 });
    await expect(linhaDaPizza).toBeHidden();
    await pizzas.getByRole('combobox').selectOption('todos');

    // A ordem muda pelo menu "⋮" de cada item (Subir e Descer).
    const nomes = () => pizzas.locator('.cardapio-item strong').allTextContents();
    const antes = await nomes();
    await pizzas
      .getByRole('row')
      .nth(1)
      .getByRole('button', { name: /^Ações de / })
      .click();
    await page.getByRole('menuitem', { name: 'Descer' }).click();
    await expect.poll(nomes).toEqual([antes[1], antes[0], ...antes.slice(2)]);
    await pizzas
      .getByRole('row')
      .nth(1)
      .getByRole('button', { name: /^Ações de / })
      .click();
    await page.getByRole('menuitem', { name: 'Descer' }).click();
    await expect.poll(nomes).toEqual(antes);

    // Edição em massa: +10% no item novo (29,90 → 32,89).
    await page.getByRole('tab', { name: 'Edição em massa' }).click();
    const massa = page.getByRole('region', { name: 'Edição em massa' });
    await massa.getByLabel('Buscar item').fill('Prato do dia');
    await massa.getByLabel('Marcar Prato do dia').check();
    await massa.getByLabel('Valor do reajuste').fill('10');
    await massa.getByRole('button', { name: 'Aplicar' }).click();
    await expect(aviso).toHaveText(/reajustado/);
    await expect(massa.getByLabel('Preço de Prato do dia')).toHaveValue('32,89');

    // Limpa: exclui a categoria (e o item) para não afetar os outros testes.
    await page.getByRole('tab', { name: /^Itens/ }).click();
    page.once('dialog', (confirmacao) => void confirmacao.accept());
    await lista.getByRole('button', { name: `Ações da categoria ${categoria}` }).click();
    await page.getByRole('menuitem', { name: 'Excluir categoria' }).click();
    await expect(botaoDaCategoria).toBeHidden();
    await expect(aviso).toHaveText(/excluída/, { timeout: 15_000 });
  });
});
