import type { Page } from '@playwright/test';
import { abrirModulo, entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test pizza
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png`, fullPage: false });
};

test.describe('pizza', () => {
  test('cria a categoria, cadastra pizzas com tamanhos, borda e adicional, e o cliente pede meio a meio', async ({
    page,
    request
  }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await abrirModulo(page, 'Cardápio');
    const sufixo = info.project.name;
    const categoria = `Pizzas da casa ${sufixo}`;
    const calabresaNome = `Calabresa ${sufixo}`;

    // Categoria do tipo Pizza: ao criar, já abre a primeira pizza.
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const nova = page.getByRole('dialog', { name: 'Nova categoria' });
    await nova.getByText('Pizza', { exact: true }).click();
    await nova.getByLabel('Nome da categoria').fill(categoria);
    await nova.getByRole('button', { name: 'Criar categoria' }).click();
    const janela = page.getByRole('dialog', { name: 'Adicionar pizza' });
    await janela.getByLabel('Nome da pizza').fill(calabresaNome);

    // Tamanho é obrigatório: sem preço, não salva.
    await janela.getByRole('button', { name: 'Salvar pizza' }).click();
    await expect(janela.getByRole('status')).toHaveText(/pelo menos um tamanho/);

    // Tamanhos digitados (Enter cria o próximo), borda e adicional, um por um.
    await janela.getByLabel('Tamanho', { exact: true }).fill('25 cm');
    await janela.getByLabel('Preço no tamanho 25 cm').fill('30');
    await janela.getByLabel('Sabores no tamanho 25 cm').selectOption('1');
    await janela.getByLabel('Preço no tamanho 25 cm').press('Enter');
    await expect(janela.getByLabel('Tamanho', { exact: true }).last()).toBeFocused();
    await janela.getByLabel('Tamanho', { exact: true }).last().fill('35 cm');
    await janela.getByLabel('Preço no tamanho 35 cm').fill('50');
    // Esta pizza tem borda? Sim: abre a primeira borda para digitar.
    await janela.getByRole('radiogroup', { name: 'Esta pizza tem borda?' }).getByText('Sim').click();
    await expect(janela.getByLabel('Nome da borda')).toBeFocused();
    // Vem obrigatória: o cliente precisa escolher (a loja pode desligar).
    await expect(janela.getByLabel('Cliente precisa escolher a borda')).toBeChecked();
    await janela.getByLabel('Nome da borda').fill('Catupiry');
    await janela.getByLabel('Preço de Catupiry').fill('8');
    await janela.getByRole('button', { name: '+ Adicional' }).click();
    await janela.getByLabel('Nome do adicional').fill('Bacon');
    await janela.getByLabel('Preço de Bacon').fill('5');
    await expect(janela.getByLabel('Máximo de adicionais')).toHaveValue('3');
    await capturar(page, `${sufixo}-pizza-1-janela`);

    // "Salvar e criar outra": a próxima já vem com os mesmos tamanhos (sem preço), borda e adicional.
    await janela.getByRole('button', { name: 'Salvar e criar outra' }).click();
    await expect(janela.getByLabel('Nome da pizza')).toHaveValue('');
    await expect(janela.getByLabel('Tamanho', { exact: true })).toHaveCount(2);
    await expect(janela.getByLabel('Preço no tamanho 35 cm')).toHaveValue('');
    await expect(janela.getByLabel('Nome da borda')).toHaveValue('Catupiry');
    await janela.getByLabel('Nome da pizza').fill('Camarão');
    await janela.getByLabel('Preço no tamanho 25 cm').fill('45');
    await janela.getByLabel('Preço no tamanho 35 cm').fill('74');
    await janela.getByRole('button', { name: 'Salvar pizza' }).click();
    await expect(janela).toBeHidden();

    const itens = page.getByRole('region', { name: `Itens de ${categoria}` });
    const calabresa = itens.getByRole('row').filter({ hasText: calabresaNome });
    await expect(calabresa.locator('.cardapio-preco-de')).toHaveText('a partir de R$ 30,00');
    await expect(page.locator('.cardapio-aviso')).toHaveText(/adicionado ao cardápio/, { timeout: 15_000 });

    // Duplicar abre a cópia para trocar o nome.
    await itens
      .getByRole('row')
      .filter({ hasText: 'Camarão' })
      .getByRole('button', { name: 'Ações de Camarão' })
      .click();
    await page.getByRole('menuitem', { name: 'Duplicar pizza' }).click();
    const copia = page.getByRole('dialog', { name: 'Editar Camarão (cópia)' });
    await expect(copia.getByLabel('Preço no tamanho 35 cm')).toHaveValue('74,00');
    await copia.getByLabel('Nome da pizza').fill('Atum');
    await copia.getByLabel('Preço no tamanho 35 cm').fill('60');
    await copia.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(itens.getByText('Atum', { exact: true })).toBeVisible();
    await capturar(page, `${sufixo}-pizza-2-lista`);

    // No cardápio do cliente: Calabresa 35 cm meio a meio com Camarão sai pelo Camarão, mais a borda.
    const slug = (
      await (await page.request.get('/api/storefront', { headers: { 'x-session-token': sessao.token } })).json()
    ).settings.slug;
    await expect
      .poll(async () => {
        const menu = (await (await page.request.get(`/api/storefront/public/${slug}`)).json()) as {
          products: { name: string; category: string; optionGroups?: { id: string }[] }[];
        };
        return menu.products.find((item) => item.category === categoria && item.name === 'Atum')?.optionGroups?.[0]?.id;
      })
      .toBe('pz-tamanho');
    const cliente = await page.context().newPage();
    await cliente.goto(`/pedido/${slug}`);
    await cliente
      .getByRole('article')
      .filter({ hasText: calabresaNome })
      .getByRole('button', { name: 'Escolher' })
      .click();
    const escolha = cliente.getByRole('dialog', { name: calabresaNome });
    await escolha.getByText('35 cm', { exact: true }).click();
    const camarao = escolha.locator('label').filter({ hasText: 'Camarão' });
    await expect(camarao).toContainText('+ R$ 24,00');
    await camarao.click();
    await escolha.getByText('Catupiry').click();
    await capturar(cliente, `${sufixo}-pizza-3-cliente`);
    await expect(escolha.getByRole('button', { name: /Adicionar · R\$ 82,00/ })).toBeVisible();

    // Duas pizzas: a borda é perguntada para cada uma (a segunda sem borda).
    await escolha.getByRole('button', { name: 'Aumentar' }).click();
    await expect(escolha.getByRole('button', { name: 'Escolha: Pizza 2 · Borda' })).toBeVisible();
    await escolha
      .getByRole('group', { name: /Pizza 2 · Borda/ })
      .getByText('Sem borda')
      .click();
    await expect(escolha.getByRole('button', { name: /Adicionar · R\$ 156,00/ })).toBeVisible();
    await capturar(cliente, `${sufixo}-pizza-4-duas`);
    await escolha.getByRole('button', { name: /Adicionar · R\$ 156,00/ }).click();
    await expect(escolha).toBeHidden();
  });

  test('categoria de pizza antiga (itens comuns) vira categoria de pizza pela janela do item', async ({
    page,
    request
  }, info) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await abrirModulo(page, 'Cardápio');
    const categoria = `Pizzas antigas ${info.project.name}`;
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const nova = page.getByRole('dialog', { name: 'Nova categoria' });
    await nova.getByLabel('Nome da categoria').fill(categoria);
    await nova.getByRole('button', { name: 'Criar categoria' }).click();
    await expect(nova).toBeHidden();

    await page.getByRole('button', { name: 'Novo item aqui' }).click();
    const item = page.getByRole('dialog', { name: 'Adicionar item' });
    await expect(item.getByRole('note')).toContainText('é uma categoria de itens comuns');
    await capturar(page, `${info.project.name}-pizza-5-transformar`);
    await item.getByRole('button', { name: 'Transformar em categoria de pizza' }).click();
    const pizza = page.getByRole('dialog', { name: 'Adicionar pizza' });
    await expect(pizza.getByRole('region', { name: 'Tamanhos' })).toBeVisible();
    await expect(pizza.getByRole('radiogroup', { name: 'Esta pizza tem borda?' })).toBeVisible();
    await expect(page.locator('.cardapio-aviso')).toHaveText(`"${categoria}" agora é uma categoria de pizza.`, {
      timeout: 15_000
    });
  });
});
