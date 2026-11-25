import type { Page } from '@playwright/test';
import { abrirModulo, entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test pizza
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png`, fullPage: false });
};

const precos = async (page: Page, valores: Record<string, string>) => {
  const janela = page.getByRole('dialog', { name: /sabor|Editar/ });
  for (const [tamanho, valor] of Object.entries(valores))
    await janela.getByLabel(`Preço no tamanho ${tamanho}`).fill(valor);
};

test.describe('categoria de pizza', () => {
  test('monta tamanhos e bordas, cadastra sabores em sequência e o cliente pede meio a meio', async ({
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

    // Categoria do tipo Pizza: já abre a montagem com Broto, Média e Grande.
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const nova = page.getByRole('dialog', { name: 'Nova categoria' });
    await nova.getByText('Pizza', { exact: true }).click();
    await nova.getByLabel('Nome da categoria').fill(categoria);
    await nova.getByRole('button', { name: 'Criar e montar a pizza' }).click();
    const montar = page.getByRole('dialog', { name: `Montar a pizza de ${categoria}` });
    await expect(montar.getByLabel('Nome do tamanho')).toHaveCount(3);
    await capturar(page, `${sufixo}-pizza-1-tamanhos`);

    // Bordas: Catupiry, R$ 8 em todos os tamanhos.
    await montar.getByRole('tab', { name: /Bordas/ }).click();
    await montar.getByText('Sim', { exact: true }).click();
    await montar.getByPlaceholder('Ex.: Catupiry').fill('Catupiry');
    for (const tamanho of ['Broto', 'Média', 'Grande'])
      await montar.getByLabel(`Preço de Catupiry no tamanho ${tamanho}`).fill('8,00');
    await capturar(page, `${sufixo}-pizza-2-bordas`);
    await montar.getByRole('button', { name: 'Salvar pizza' }).click();
    await expect(montar).toBeHidden();

    // Sabores um atrás do outro: "Salvar e adicionar outro" abre a janela de novo, vazia.
    const itens = page.getByRole('region', { name: `Itens de ${categoria}` });
    await itens.getByRole('button', { name: 'Adicionar sabor' }).click();
    const sabor = page.getByRole('dialog', { name: 'Adicionar sabor' });
    await sabor.getByLabel('Nome do sabor').fill(calabresaNome);
    await precos(page, { Broto: '30', Média: '40', Grande: '50' });
    await capturar(page, `${sufixo}-pizza-3-sabor`);
    await sabor.getByRole('button', { name: 'Salvar e adicionar outro' }).click();
    await expect(sabor.getByLabel('Nome do sabor')).toHaveValue('');
    await sabor.getByLabel('Nome do sabor').fill('Camarão');
    await precos(page, { Broto: '45', Média: '60', Grande: '74' });
    await sabor.getByRole('button', { name: 'Salvar sabor' }).click();
    await expect(sabor).toBeHidden();
    const calabresa = itens.getByRole('listitem').filter({ hasText: calabresaNome });
    await expect(calabresa.getByLabel('Preço por tamanho')).toContainText('R$ 50,00');
    await expect(page.getByRole('status')).toHaveText(/adicionado ao cardápio/, { timeout: 15_000 });

    // Duplicar abre a cópia para trocar o nome.
    await itens
      .getByRole('listitem')
      .filter({ hasText: 'Camarão' })
      .getByRole('button', { name: 'Ações de Camarão' })
      .click();
    await page.getByRole('menuitem', { name: 'Duplicar sabor' }).click();
    const copia = page.getByRole('dialog', { name: 'Editar Camarão (cópia)' });
    await expect(copia.getByLabel('Preço no tamanho Grande')).toHaveValue('74,00');
    await copia.getByLabel('Nome do sabor').fill('Atum');
    await copia.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(itens.getByText('Atum', { exact: true })).toBeVisible();
    await capturar(page, `${sufixo}-pizza-4-lista`);

    // No cardápio do cliente: Calabresa grande meio a meio com Camarão sai pelo Camarão, mais a borda.
    const slug = (
      await (await page.request.get('/api/storefront', { headers: { 'x-session-token': sessao.token } })).json()
    ).settings.slug;
    await expect
      .poll(async () => {
        const menu = (await (await page.request.get(`/api/storefront/public/${slug}`)).json()) as {
          products: { name: string; category: string; optionGroups?: { id: string }[] }[];
        };
        return menu.products.find((item) => item.category === categoria && item.name === calabresaNome)
          ?.optionGroups?.[0]?.id;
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
    await escolha.getByText('Grande (8 fatias)').click();
    await escolha.getByText('Camarão', { exact: true }).click();
    await expect(escolha.locator('label').filter({ hasText: 'Camarão' })).toContainText('+ R$ 24,00');
    await escolha.getByText('Catupiry').last().click();
    await capturar(cliente, `${sufixo}-pizza-5-cliente`);
    await expect(escolha.getByRole('button', { name: /Adicionar · R\$ 82,00/ })).toBeVisible();
  });
});
