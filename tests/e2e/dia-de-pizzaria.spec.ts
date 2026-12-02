import type { Page } from '@playwright/test';
import {
  abrirGestor,
  abrirModulo,
  cartaoDoPedido,
  colunaDaEtapa,
  definirTema,
  entrarPelaApi,
  iniciarSessao,
  irParaEtapa,
  lojaDemo
} from './ajudas';
import { expect, test } from './fixtures';

// Um dia de pizzaria de ponta a ponta: o cliente pede pelo cardápio (2 pizzas, bordas diferentes, entrega),
// a loja aceita, a cozinha vê e marca pronto, o entregador é escolhido no pedido, o pedido sai e é finalizado, e o
// cliente acompanha tudo. No celular a loja usa o modo noite.
// Capturas para revisar a tela (opcional): E2E_CAPTURAS=pasta npx playwright test dia-de-pizzaria
const capturar = async (page: Page, nome: string) => {
  const pasta = process.env.E2E_CAPTURAS;
  if (!pasta) return;
  // Espera as animações de entrada terminarem para a captura mostrar a tela como o cliente vê.
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${pasta}/${nome}.png` });
};

const AREA = {
  address: {
    cep: '22780580',
    street: 'Rua Reverência',
    number: '400',
    complement: '',
    neighborhood: 'Curicica',
    city: 'Rio de Janeiro',
    state: 'RJ',
    center: [-22.957, -43.383],
    geocodingPrecision: 'street'
  },
  // Área grande em volta de Curicica: o endereço do cliente cai dentro dela.
  zones: [
    {
      id: 'sim-curicica',
      name: 'Curicica e arredores',
      active: true,
      fee: 7,
      radiusKm: 0,
      minimumOrder: 0,
      center: [-22.957, -43.383],
      color: '#b80c00',
      points: [
        [-22.9, -43.45],
        [-22.9, -43.3],
        [-23.02, -43.3],
        [-23.02, -43.45]
      ]
    }
  ]
};

test.describe('dia de pizzaria', () => {
  test('cliente pede 2 pizzas com entrega e a loja atende até a entrega', async ({ page, request }, info) => {
    test.setTimeout(150_000);
    const sessao = await entrarPelaApi(request);
    const cabecalho = { 'x-session-token': sessao.token };
    const sufixo = `${info.project.name}-${Date.now()}`;
    const pizzaNome = `Portuguesa ${info.project.name}`;
    const cliente = `Joana ${sufixo}`;
    const entregador = `Caio ${sufixo}`;
    const loja = await lojaDemo(request, sessao);
    // Telefone único por execução: o histórico do cliente no PDV é só deste pedido.
    const telefone = `2198${String(Date.now()).slice(-7)}`;

    // Preparação da loja: área de entrega, entregador e uma pizza com 2 tamanhos e borda obrigatória.
    expect((await request.put('/api/storefront/delivery', { headers: cabecalho, data: AREA })).ok()).toBeTruthy();
    const dados = await (await request.get('/api/storefront', { headers: cabecalho })).json();
    expect(
      (
        await request.put('/api/storefront/settings', {
          headers: cabecalho,
          data: { ...dados.settings, acceptingOrders: true, deliveryEnabled: true, pickupEnabled: true }
        })
      ).ok()
    ).toBeTruthy();
    await request.post('/api/couriers', {
      headers: cabecalho,
      data: { name: entregador, phone: '21988880000', vehicle: 'moto', paymentPerDelivery: 6, active: true }
    });
    const produtos = (dados.products as { name: string; category: string }[]).filter((item) => item.name !== pizzaNome);
    const salvo = await request.put('/api/storefront/catalog', {
      headers: cabecalho,
      data: {
        products: [
          ...produtos,
          {
            id: `sim-pizza-${info.project.name}`,
            name: pizzaNome,
            description: 'Presunto, ovo, cebola e azeitona',
            category: produtos[0]?.category ?? 'Pizzas',
            price: 0,
            available: true,
            pizza: {
              sizes: [
                { id: 'media', name: 'Média', price: 42, maxFlavors: 1 },
                { id: 'grande', name: 'Grande', price: 58, maxFlavors: 1 }
              ],
              crusts: {
                min: 1,
                max: 1,
                items: [
                  { id: 'catupiry', name: 'Catupiry', price: 9 },
                  { id: 'cheddar', name: 'Cheddar', price: 8 }
                ]
              }
            }
          }
        ]
      }
    });
    expect(salvo.ok(), 'salvar a pizza da simulação').toBeTruthy();

    // ---------- Cliente, no cardápio digital ----------
    await page.goto(`/pedido/${loja.slug}`);
    // As fotos chegam pelo endereço delas (não dentro dos dados do cardápio) e aparecem.
    const foto = page.locator('article img').first();
    await expect(foto).toHaveAttribute('src', /\/api\/storefront\/public\/.+\/imagem\/produto\/.+\?v=/);
    await expect.poll(() => foto.evaluate((imagem: HTMLImageElement) => imagem.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('article').filter({ hasText: pizzaNome }).getByRole('button', { name: 'Escolher' }).click();
    const escolha = page.getByRole('dialog', { name: pizzaNome });
    await escolha.getByText('Grande', { exact: true }).click();
    await escolha.getByText('Catupiry').click();
    await escolha.getByRole('button', { name: 'Aumentar' }).click();
    // A segunda pizza tem a própria pergunta da borda.
    await escolha
      .getByRole('group', { name: /Pizza 2 · Borda/ })
      .getByText('Cheddar')
      .click();
    // 58 + 9 (Catupiry) + 58 + 8 (Cheddar) = 133
    await expect(escolha.getByRole('button', { name: /Adicionar · R\$ 133,00/ })).toBeVisible();
    await capturar(page, `${info.project.name}-dia-1-pizzas`);
    await escolha.getByRole('button', { name: /Adicionar · R\$ 133,00/ }).click();
    await expect(escolha).toBeHidden();

    await page.getByRole('button', { name: /Ver carrinho/ }).click();
    const carrinho = page.getByRole('dialog', { name: 'Carrinho' });
    await expect(carrinho.getByText('Catupiry')).toBeVisible();
    await expect(carrinho.getByText('Cheddar')).toBeVisible();
    await capturar(page, `${info.project.name}-dia-2-carrinho`);
    await carrinho.getByRole('button', { name: 'Continuar' }).click();

    await expect(page.getByRole('heading', { name: 'Onde entregamos seu pedido?' })).toBeVisible();
    await page.getByLabel('Nome', { exact: true }).fill(cliente);
    await page.getByLabel(/^(WhatsApp|Celular)$/).fill(telefone);
    await page.getByRole('button', { name: /^Entrega/ }).click();
    await page.getByPlaceholder('00000-000').fill('22780-580');
    // A rua vem do CEP; o cliente completa o número.
    await expect(page.getByLabel('Rua')).not.toHaveValue('', { timeout: 20_000 });
    await page.getByLabel('Número').fill('120');
    await expect(page.getByText(/R\$\s7,00/).first()).toBeVisible({ timeout: 30_000 });
    await capturar(page, `${info.project.name}-dia-3-entrega`);
    await page.getByRole('radio', { name: 'Dinheiro' }).check();
    await page.getByRole('button', { name: /^Fazer pedido/ }).click();

    await expect(page).toHaveURL(/\/pedido\/status\/[\w-]+/);
    await expect(page.getByRole('heading', { level: 1, name: /^Pedido #\d+$/ })).toBeVisible();
    await expect(page.getByText(/R\$\s140,00/).first()).toBeVisible();
    await capturar(page, `${info.project.name}-dia-4-acompanhamento`);

    // ---------- Loja, no gestor de pedidos (outra aba; no celular, modo noite) ----------
    const lojaPagina = await page.context().newPage();
    const errosDaLoja: string[] = [];
    lojaPagina.on('pageerror', (erro) => errosDaLoja.push(erro.message));
    lojaPagina.on('console', (mensagem) => {
      if (mensagem.type() === 'error' && !/about:srcdoc/.test(mensagem.text())) errosDaLoja.push(mensagem.text());
    });
    await iniciarSessao(lojaPagina, sessao);
    if (info.project.name === 'celular') await definirTema(lojaPagina, 'dark');
    await abrirGestor(lojaPagina);
    await irParaEtapa(lojaPagina, 'waiting');
    const comanda = cartaoDoPedido(lojaPagina, cliente);
    await expect(comanda).toBeVisible({ timeout: 20_000 });
    // O cartão é compacto: os itens ficam no pedido aberto ao lado.
    await comanda.click();
    await expect(lojaPagina.locator('.gestor-detalhe')).toContainText(pizzaNome);
    await capturar(lojaPagina, `${info.project.name}-dia-5-gestor-novo`);
    await lojaPagina.getByRole('button', { name: 'Fechar o pedido' }).click();
    await comanda.getByRole('button', { name: /Aceitar pedido/ }).click();

    // A cozinha vê o pedido em preparo, com as bordas.
    await lojaPagina.goto('/dashboard');
    await abrirModulo(lojaPagina, 'Cozinha');
    const cozinha = lojaPagina.locator('.kitchen-display');
    await expect(cozinha.getByText(cliente).first()).toBeVisible();
    await expect(cozinha.getByText(/Catupiry/).first()).toBeVisible();
    await capturar(lojaPagina, `${info.project.name}-dia-6-cozinha`);

    // De volta ao gestor: o pedido fica pronto, o entregador é escolhido no pedido aberto ao lado e ele sai.
    await abrirGestor(lojaPagina);
    await irParaEtapa(lojaPagina, 'preparing');
    await comanda.getByRole('button', { name: /Pedido pronto/ }).click();
    await irParaEtapa(lojaPagina, 'ready');
    await expect(colunaDaEtapa(lojaPagina, 'ready').filter({ has: comanda })).toBeVisible();
    await comanda.click();
    const seletor = lojaPagina.getByLabel('Entregador do pedido');
    await seletor.selectOption({ label: entregador });
    await expect(lojaPagina.locator('.gestor-detalhe').getByRole('status')).toBeVisible();
    await capturar(lojaPagina, `${info.project.name}-dia-7-entregador`);
    await lojaPagina.getByRole('button', { name: 'Fechar o pedido' }).click();

    await irParaEtapa(lojaPagina, 'ready');
    await comanda.getByRole('button', { name: /Saiu para entrega/ }).click();
    await irParaEtapa(lojaPagina, 'delivery');
    await expect(comanda).toContainText(`Com ${entregador.split(' ')[0]}`);
    await comanda.getByRole('button', { name: /Pedido entregue/ }).click();
    await irParaEtapa(lojaPagina, 'finished');
    await expect(colunaDaEtapa(lojaPagina, 'finished').filter({ has: comanda })).toBeVisible();
    await capturar(lojaPagina, `${info.project.name}-dia-8-finalizado`);

    // O cliente vê o pedido concluído na página de acompanhamento.
    await page.reload();
    await expect(page.getByText('Concluído').first()).toBeVisible({ timeout: 20_000 });
    await capturar(page, `${info.project.name}-dia-9-cliente-concluido`);

    expect(errosDaLoja, 'erros de JavaScript/console no gestor de pedidos').toEqual([]);
  });
});
