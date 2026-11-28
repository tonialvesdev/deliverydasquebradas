import type { APIRequestContext } from '@playwright/test';
import { abrirModulo, entrarPelaApi, iniciarSessao, lojaDemo, type Loja, type Sessao } from './ajudas';
import { expect, test } from './fixtures';

/**
 * Recursos novos: prazo pela fila e freio automático, entrega acompanhada no mapa, engenharia de cardápio,
 * previsão e compras, comparação com o mercado, clube (em breve), licença do uso sem internet e saída da conta.
 */

let sessao: Sessao;
let loja: Loja;
const cabecalho = () => ({ 'x-session-token': sessao.token });

test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
  loja = await lojaDemo(request, sessao);
});

// Falhas de rede provocadas de propósito aparecem no console do navegador.
const REDE_CAIDA = /net::ERR_|Failed to load resource|Failed to fetch|NetworkError|Load failed/i;

/** Pedido do PDV direto pela API (em preparo, para ocupar a cozinha). */
async function pedidoDoBalcao(request: APIRequestContext, cliente: string, extra: Record<string, unknown> = {}) {
  const resposta = await request.post('/api/storefront/orders', {
    headers: cabecalho(),
    data: {
      customerName: cliente,
      customerPhone: '21988887777',
      fulfillment: 'pickup',
      status: 'preparing',
      items: [{ productId: loja.produto.id, name: loja.produto.name, quantity: 1, unitPrice: loja.produto.price }],
      deliveryFee: 0,
      paymentLabel: 'Dinheiro',
      ...extra
    }
  });
  expect(resposta.ok(), `criar o pedido de ${cliente}`).toBeTruthy();
  return (await resposta.json()) as { id: string; publicToken: string; orderNumber: number };
}

/** Finaliza os pedidos abertos de testes anteriores: a cozinha começa vazia. */
async function esvaziarCozinha(request: APIRequestContext) {
  const pedidos = (await (await request.get('/api/storefront/orders', { headers: cabecalho() })).json()) as {
    id: string;
    status: string;
  }[];
  for (const pedido of pedidos.filter((item) => item.status === 'waiting' || item.status === 'preparing'))
    await request.patch(`/api/storefront/orders/${pedido.id}`, { headers: cabecalho(), data: { status: 'finished' } });
}

test.describe('novidades', () => {
  test('as telas novas abrem no painel e o que não está pronto fica fora do menu', async ({ page }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');

    const telas: [string, string][] = [
      ['Prazo e cozinha cheia', 'Prazo e cozinha cheia'],
      ['Desempenho do cardápio', 'Desempenho do cardápio'],
      ['Estoque', 'Ficha técnica e estoque'],
      ['Satisfação', 'Satisfação dos clientes']
    ];
    for (const [cartao, titulo] of telas) {
      await abrirModulo(page, cartao);
      await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
      // Nenhuma tela fica presa no "carregando".
      await expect(page.locator('.loading-rows, [aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
      await page.screenshot({ path: `test-results/novidades/${cartao}.png`, fullPage: true });
      await page.getByRole('button', { name: '‹ Início' }).first().dispatchEvent('click');
    }

    // A análise de reclamações do Leo fica na Satisfação.
    await abrirModulo(page, 'Satisfação');
    await expect(page.getByRole('button', { name: 'Pedir análise ao Leo' })).toBeVisible();
    await page.getByRole('button', { name: '‹ Início' }).first().dispatchEvent('click');

    // Clube (ainda não pronto) e Comparar com o mercado (sem lojas suficientes) saíram do Início,
    // mas o endereço continua abrindo a tela.
    await expect(
      page.locator('.home-card', { has: page.locator('strong', { hasText: /^Clube de assinatura$/ }) })
    ).toHaveCount(0);
    await page.goto('/dashboard?tela=clube-de-assinatura');
    await expect(page.getByRole('heading', { level: 1, name: /Clube de assinatura/ })).toBeVisible();
    await expect(page.getByText('Em breve')).toBeVisible();
    await page.goto('/dashboard?tela=comparar-com-o-mercado');
    await expect(page.getByRole('heading', { level: 1, name: 'Comparar com o mercado' })).toBeVisible();
  });

  test('cozinha cheia: o freio pausa o cardápio, o cliente vê quando volta e "Voltar a receber agora" reabre', async ({
    page,
    request
  }) => {
    await esvaziarCozinha(request);
    // Cozinha para 1 pedido, +30 min por pedido a mais; pausa aos 70 min por 20 min (prazo normal: 50).
    const salvar = await request.put('/api/storefront/settings', {
      headers: cabecalho(),
      data: {
        estimatedDeliveryMinutes: 50,
        rush: { enabled: true, kitchenCapacity: 1, minutesPerExtraOrder: 30, pauseAboveMinutes: 70, pauseMinutes: 20 }
      }
    });
    expect(salvar.ok()).toBeTruthy();

    await pedidoDoBalcao(request, 'Fila Um');
    // Com 1 pedido o prazo ainda é o normal e a loja segue aberta.
    let situacao = await (await request.get('/api/storefront/settings/rush', { headers: cabecalho() })).json();
    expect(situacao.estimate.delivery).toBe(50);
    expect(situacao.pausedUntil).toBeUndefined();

    await pedidoDoBalcao(request, 'Fila Dois');
    // 2 pedidos: 50 + 30 = 80 min, passou dos 70 → pausa automática.
    await expect
      .poll(
        async () =>
          (await (await request.get('/api/storefront/settings/rush', { headers: cabecalho() })).json()).pausedUntil
      )
      .toBeTruthy();

    // O cliente vê a loja pausada com o horário de volta, e o pedido é recusado com o motivo.
    await page.goto(`/pedido/${loja.slug}`);
    await expect(page.locator('.storefront-status')).toContainText('Muitos pedidos agora · voltamos às');
    await page.screenshot({ path: 'test-results/novidades/cardapio-pausado.png' });

    // No painel, a tela de prazo mostra a pausa e reabre a loja.
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await abrirModulo(page, 'Prazo e cozinha cheia');
    await expect(page.getByText(/Loja pausada pela cozinha cheia até/)).toBeVisible();
    await expect(page.getByText(/2 pedido\(s\) na cozinha/)).toBeVisible();
    await page.screenshot({ path: 'test-results/novidades/prazo-pausado.png', fullPage: true });
    await page.getByRole('button', { name: 'Voltar a receber agora' }).click();
    await expect(page.getByText('A loja voltou a receber pedidos.')).toBeVisible();
    await expect(page.getByText(/Loja pausada pela cozinha cheia/)).toHaveCount(0);

    // Cardápio aberto de novo, com o prazo pela fila (80 min) no lugar do fixo.
    await page.goto(`/pedido/${loja.slug}`);
    await expect(page.locator('.storefront-status')).not.toContainText('Muitos pedidos');
    // A conta demo só tem retirada no cardápio: 25 min normais + 30 da fila.
    await expect(page.locator('.storefront-estimates')).toContainText('Retirada em 55 min');

    // Desliga o cálculo para não afetar os outros testes.
    await request.put('/api/storefront/settings', {
      headers: cabecalho(),
      data: { rush: { enabled: false, pauseAboveMinutes: 0 } }
    });
    await esvaziarCozinha(request);
  });

  test('entrega acompanhada: o entregador compartilha a posição e o cliente vê no mapa', async ({
    page,
    browser,
    request
  }) => {
    // Entregador com link pessoal.
    const criado = await request.post('/api/couriers', {
      headers: cabecalho(),
      data: { name: 'Leandro Teste', phone: '21977776666', vehicle: 'moto', paymentPerDelivery: 7, active: true }
    });
    expect(criado.ok(), 'cadastrar o entregador').toBeTruthy();
    const entregador = (await criado.json()) as { id: string };
    const { token } = (await (
      await request.post(`/api/couriers/${entregador.id}/link`, { headers: cabecalho(), data: {} })
    ).json()) as { token: string };

    // Pedido de entrega em preparo, com o entregador escolhido.
    const pedido = await pedidoDoBalcao(request, 'Cliente Do Mapa', {
      fulfillment: 'delivery',
      deliveryFee: 6,
      address: {
        cep: '22031070',
        street: 'Rua Siqueira Campos',
        number: '200',
        complement: '',
        neighborhood: 'Copacabana',
        city: 'Rio de Janeiro',
        state: 'RJ'
      }
    });
    const escolha = await request.patch(`/api/storefront/orders/${pedido.id}/courier`, {
      headers: cabecalho(),
      data: { courierId: entregador.id }
    });
    expect(escolha.ok(), 'escolher o entregador').toBeTruthy();

    // Celular do entregador, com a localização liberada.
    const celular = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'pt-BR',
      geolocation: { latitude: -22.9671, longitude: -43.1859, accuracy: 15 },
      permissions: ['geolocation']
    });
    const entregadorPagina = await celular.newPage();
    await entregadorPagina.goto(`/entregador/${token}`);
    const cartao = entregadorPagina.locator('.courier-order', { hasText: `Pedido #${pedido.orderNumber}` });
    await expect(cartao).toBeVisible();
    await cartao.getByRole('button', { name: 'Peguei · saí para entrega' }).click();
    await expect(entregadorPagina.locator('.courier-sharing.is-on')).toContainText('Compartilhando sua localização');
    await entregadorPagina.screenshot({ path: 'test-results/novidades/entregador.png', fullPage: true });

    // O cliente vê o entregador no mapa do acompanhamento.
    await page.goto(`/pedido/status/${pedido.publicToken}`);
    await expect(page.locator('.courier-map')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.courier-map')).toContainText('posição ao vivo');
    await expect(page.locator('.courier-map-pin')).toBeVisible();
    await page.screenshot({ path: 'test-results/novidades/cliente-mapa.png', fullPage: true });

    // Entregou: a posição é apagada e o mapa some.
    await cartao.getByRole('button', { name: 'Entreguei' }).click();
    await expect(entregadorPagina.locator('.courier-sharing')).toHaveCount(0);
    const depois = await (await request.get(`/api/storefront/public/orders/${pedido.publicToken}`)).json();
    expect(depois.status).toBe('finished');
    expect(depois.courierLocation).toBeUndefined();
    await celular.close();
  });

  test('sem internet: abre com a licença em dia e bloqueia depois de 72 horas', async ({ page, errosDoNavegador }) => {
    errosDoNavegador.ignorar(REDE_CAIDA);
    errosDoNavegador.ignorar(/Conecte-se à internet|72 horas/);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await expect(page.locator('.home-launcher')).toBeVisible();
    // O painel guarda a licença assinada pelo servidor.
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('maispedido_offline_license')))
      .toBeTruthy();

    // Servidor fora do ar (o app continua carregando; só a API cai): abre com as cópias guardadas.
    await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
    await page.reload();
    await expect(page.locator('.home-launcher')).toBeVisible();

    // 73 horas depois, ainda sem servidor: não abre com dados antigos e explica o motivo.
    await page.clock.install({ time: Date.now() + 73 * 3_600_000 });
    await page.reload();
    await expect(page.getByText(/mais de 72 horas sem falar com o servidor/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Conecte-se à internet' })).toBeVisible();
    await expect(page.locator('.home-launcher')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/novidades/licenca-vencida.png' });
    await page.unroute('**/api/**');
  });

  test('sair da conta apaga os dados da loja do computador e mantém os pedidos ainda não enviados', async ({
    page
  }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await expect(page.locator('.home-launcher')).toBeVisible();
    const loja = String(sessao.user.businessId);
    await page.evaluate((id) => {
      window.localStorage.setItem(`maispedido_pdv_${id}_orders_cache`, '[{"cliente":"Ana"}]');
      window.localStorage.setItem(`maispedido_pdv_${id}_offline_queue`, '[{"pendente":true}]');
      window.localStorage.setItem(`maispedido_thermal_printer_${id}`, '{"largura":80}');
    }, loja);
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('maispedido_offline_license')))
      .toBeTruthy();

    // No celular, o menu da conta fica dentro do menu lateral, que começa fechado.
    const abrirMenu = page.getByRole('button', { name: 'Abrir menu' });
    if (await abrirMenu.isVisible()) {
      await abrirMenu.click();
      // A conta fica no fim do menu lateral.
      await page.locator('.account-trigger').scrollIntoViewIfNeeded();
    }
    await page.locator('.account-trigger').click();
    await page
      .getByRole('dialog', { name: 'Opções da conta' })
      .getByRole('button', { name: 'Sair', exact: true })
      .click();
    await expect(page).toHaveURL(/\/login/);
    const restou = await page.evaluate((id) => {
      const ler = (chave: string) => window.localStorage.getItem(chave);
      return {
        copiaDePedidos: ler(`maispedido_pdv_${id}_orders_cache`),
        filaOffline: ler(`maispedido_pdv_${id}_offline_queue`),
        impressora: ler(`maispedido_thermal_printer_${id}`),
        licenca: ler('maispedido_offline_license'),
        sessao: ler('maispedido_session')
      };
    }, loja);
    expect(restou).toEqual({
      copiaDePedidos: null,
      filaOffline: '[{"pendente":true}]',
      impressora: '{"largura":80}',
      licenca: null,
      sessao: null
    });
  });

  test('engenharia de cardápio, previsão e comparação com dados: quadrantes, lista de compras e medianas', async ({
    page
  }) => {
    // A conta demo não tem ficha técnica nem semanas de histórico: as respostas da API vêm com dados de exemplo
    // para conferir como as telas ficam preenchidas.
    await page.route('**/api/stock/menu-engineering**', (route) =>
      route.fulfill({
        json: {
          from: '2026-10-17',
          to: '2026-11-15',
          popularityCut: 17.5,
          marginCut: 16.6,
          withoutRecipe: [{ name: 'Batata frita', quantity: 30 }],
          rows: [
            {
              productId: 'a',
              name: 'X-Bacon',
              category: 'Lanches',
              quantity: 40,
              unitMargin: 30,
              totalMargin: 1200,
              mixPercent: 40,
              className: 'estrela'
            },
            {
              productId: 'b',
              name: 'X-Salada',
              category: 'Lanches',
              quantity: 50,
              unitMargin: 5,
              totalMargin: 250,
              mixPercent: 50,
              className: 'burro-de-carga'
            },
            {
              productId: 'c',
              name: 'Costela',
              category: 'Especiais',
              quantity: 5,
              unitMargin: 40,
              totalMargin: 200,
              mixPercent: 5,
              className: 'quebra-cabeca'
            },
            {
              productId: 'd',
              name: 'Veggie',
              category: 'Lanches',
              quantity: 5,
              unitMargin: 2,
              totalMargin: 10,
              mixPercent: 5,
              className: 'abacaxi'
            }
          ]
        }
      })
    );
    const dias = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
    await page.route('**/api/stock/forecast', (route) =>
      route.fulfill({
        json: {
          weeks: 4,
          hasRecipes: true,
          days: dias.map((weekday, index) => ({
            day: `2026-11-${16 + index}`,
            weekday,
            orders: [18, 15, 20, 24, 41, 52, 37][index],
            revenue: [900, 750, 1000, 1200, 2050, 2600, 1850][index],
            basedOnWeeks: 4
          })),
          products: [
            { name: 'X-Bacon', quantity: 96 },
            { name: 'X-Salada', quantity: 80 }
          ],
          shopping: [
            { ingredientId: 'p', name: 'Pão brioche', unit: 'un', need: 210, stock: 60, minStock: 40, buy: 190 },
            { ingredientId: 'c', name: 'Carne 150 g', unit: 'kg', need: 31.5, stock: 12, minStock: 5, buy: 24.5 },
            { ingredientId: 'q', name: 'Queijo prato', unit: 'kg', need: 4.2, stock: 9, minStock: 2, buy: 0 }
          ]
        }
      })
    );
    await page.route('**/api/dashboard/benchmark', (route) =>
      route.fulfill({
        json: {
          own: { businessId: 'b', segment: 'Hamburgueria', state: 'RJ', orders: 600, values: {} },
          comparison: {
            group: 'Hamburgueria em RJ',
            peers: 12,
            metrics: [
              { id: 'ticket', own: 48.9, median: 55.2, diffPercent: -11, better: false },
              { id: 'ordersPerDay', own: 21.3, median: 17.4, diffPercent: 22, better: true },
              { id: 'cancelRate', own: 3.1, median: 4.5, diffPercent: -31, better: true },
              { id: 'rating', own: 4.6, median: 4.7, diffPercent: -2, better: false },
              { id: 'repeatRate', own: 34, median: 28, diffPercent: 21, better: true }
            ]
          }
        }
      })
    );
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');

    // Engenharia de cardápio é a primeira aba de "Desempenho do cardápio".
    await abrirModulo(page, 'Desempenho do cardápio');
    for (const quadrante of ['Estrela', 'Burro de carga', 'Quebra-cabeça', 'Abacaxi'])
      await expect(page.locator('.menu-engineering-quadrant h2', { hasText: quadrante })).toBeVisible();
    await expect(page.getByText('Batata frita (30)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pedir análise ao Bruno' })).toBeVisible();
    await page.screenshot({ path: 'test-results/novidades/engenharia-com-dados.png', fullPage: true });
    await page.getByRole('button', { name: '‹ Início' }).first().dispatchEvent('click');

    // A previsão de compras virou aba do Estoque.
    await abrirModulo(page, 'Estoque');
    await page.getByRole('tab', { name: 'Previsão e compras' }).click();
    await expect(page.locator('.forecast-days article')).toHaveCount(7);
    await expect(page.locator('.forecast-table tbody tr.is-buy')).toHaveCount(2);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copiar lista para o fornecedor' }).click();
    await expect(page.getByText('Lista copiada.', { exact: false })).toBeVisible();
    const lista = await page.evaluate(() => navigator.clipboard.readText());
    expect(lista).toContain('- Pão brioche: 190 un');
    expect(lista).toContain('- Carne 150 g: 24,5 kg');
    expect(lista).not.toContain('Queijo');
    await page.screenshot({ path: 'test-results/novidades/previsao-com-dados.png', fullPage: true });
    await page.getByRole('button', { name: '‹ Início' }).first().dispatchEvent('click');

    // Fora do menu até haver lojas suficientes, mas o endereço continua abrindo.
    await page.goto('/dashboard?tela=comparar-com-o-mercado');
    await expect(page.getByText('Comparando com 12 lojas: Hamburgueria em RJ.')).toBeVisible();
    await expect(page.locator('.benchmark-list article.is-worse')).toHaveCount(2);
    await expect(page.getByText('você está 11% abaixo')).toBeVisible();
    await page.screenshot({ path: 'test-results/novidades/mercado-com-dados.png', fullPage: true });
  });

  test('a tabela de planos mostra os usos de cada IA por plano, sem o atendente de IA (desligado)', async ({
    page
  }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/planos');
    await expect(page.getByRole('cell', { name: 'Imagens para as redes sociais com a Lia (ChatGPT)' })).toBeVisible();
    await expect(page.getByText('Atendente de IA no WhatsApp')).toHaveCount(0);
    // Essencial, CRM, CRM AI.
    const nina = page.locator('tr', { hasText: 'Nina (fidelização)' });
    await expect(nina.getByRole('cell')).toHaveText(['Nina (fidelização)', '—', '50/mês', '100/mês']);
    const leo = page.locator('tr', { hasText: 'Leo (vendas)' });
    await expect(leo.getByRole('cell')).toHaveText(['Leo (vendas)', '30/mês', '80/mês', '150/mês']);
    if (process.env.E2E_CAPTURAS)
      await page.screenshot({ path: `${process.env.E2E_CAPTURAS}/planos-limites.png`, fullPage: true });
  });
});

test.describe('novidades no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a tela de prazo cabe na largura do celular', async ({ page }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await abrirModulo(page, 'Prazo e cozinha cheia');
    await expect(page.getByRole('heading', { level: 1, name: 'Prazo e cozinha cheia' })).toBeVisible();
    await page.getByLabel('Calcular o prazo pela fila da cozinha').check();
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sobra, 'rolagem horizontal').toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'test-results/novidades/prazo-celular.png', fullPage: true });
  });
});
