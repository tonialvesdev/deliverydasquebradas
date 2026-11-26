import type { Page } from '@playwright/test';
import { abrirPdv, entrarPelaApi, iniciarSessao, lojaDemo } from './ajudas';
import { expect, test } from './fixtures';

// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test cliente-frequente
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (pasta) await page.screenshot({ path: `${pasta}/${nome}.png` });
};

const endereco = (street: string, number: string) => ({
  cep: '22775-040',
  street,
  number,
  complement: '',
  neighborhood: 'Curicica',
  city: 'Rio de Janeiro',
  state: 'RJ'
});

test.describe('cliente que já comprou, pelo telefone no PDV', () => {
  test('mostra o histórico, deixa escolher um endereço usado e repete o último pedido', async ({
    page,
    request
  }, info) => {
    const sessao = await entrarPelaApi(request);
    const cabecalho = { 'x-session-token': sessao.token };
    const loja = await lojaDemo(request, sessao);
    // Telefone único por execução: o histórico é só destes pedidos.
    const telefone = `219${String(Date.now()).slice(-8)}`;
    const cliente = `Rosana ${info.project.name}`;
    for (const [rua, numero, quantidade] of [
      ['Rua Dom Maurício', '95', 1],
      ['Estrada dos Bandeirantes', '1200', 2]
    ] as const) {
      const criado = await request.post('/api/storefront/orders', {
        headers: cabecalho,
        data: {
          source: 'pdv',
          status: 'finished',
          customerName: cliente,
          customerPhone: telefone,
          fulfillment: 'delivery',
          address: endereco(rua, numero),
          items: [{ productId: loja.produto.id, name: loja.produto.name, quantity: quantidade, unitPrice: 20 }],
          deliveryFee: 0,
          paymentLabel: 'Pix'
        }
      });
      expect(criado.ok(), 'criar pedido antigo do cliente').toBeTruthy();
    }

    await iniciarSessao(page, sessao);
    await abrirPdv(page);
    await page.locator('.pdv-new-order').click();
    await page.getByPlaceholder('(11) 99999-9999').fill(telefone);

    const cartao = page.getByRole('region', { name: 'Histórico do cliente na loja' });
    await expect(cartao).toBeVisible();
    await expect(cartao).toContainText('2');
    await expect(cartao).toContainText('Último pedido');
    await expect(page.getByPlaceholder('Ex.: Maria Silva')).toHaveValue(cliente);

    // O último endereço vem preenchido; o outro fica a um clique.
    const enderecos = cartao.getByRole('group', { name: 'Endereços que o cliente já usou' });
    await expect(enderecos.getByRole('button', { name: /Estrada dos Bandeirantes, 1200/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await enderecos.getByRole('button', { name: /Rua Dom Maurício, 95/ }).click();
    await expect(page.getByPlaceholder('Ex.: Rua das Flores')).toHaveValue('Rua Dom Maurício');
    await expect(page.getByPlaceholder('400')).toHaveValue('95');
    await capturar(page, `${info.project.name}-cliente-1-cartao`);

    await enderecos.getByRole('button', { name: 'Outro endereço' }).click();
    await expect(page.getByPlaceholder('Ex.: Rua das Flores')).toHaveValue('');

    await cartao.getByRole('button', { name: 'Repetir último pedido' }).click();
    await expect(cartao.getByRole('status')).toContainText('adicionados ao carrinho');
    await capturar(page, `${info.project.name}-cliente-2-repetido`);
  });
});
