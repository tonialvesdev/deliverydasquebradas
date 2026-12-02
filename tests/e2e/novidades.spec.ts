import type { APIRequestContext } from '@playwright/test';
import { entrarPelaApi, iniciarSessao, lojaDemo, type Loja, type Sessao } from './ajudas';
import { expect, test } from './fixtures';

/** Entrega acompanhada no mapa, licença do uso sem internet, saída da conta e a tabela de planos. */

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

test.describe('novidades', () => {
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
    // Entrega própria: o repasse do motoboy fica gravado no pedido e a plataforma não fica com nada.
    expect(await escolha.json()).toMatchObject({ deliveryMode: 'own', courierPayout: 7, platformMargin: 0 });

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
    await expect(page.locator('.painel-trilho')).toBeVisible();
    // O painel guarda a licença assinada pelo servidor.
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('deliverydq_offline_license')))
      .toBeTruthy();

    // Servidor fora do ar (o app continua carregando; só a API cai): abre com as cópias guardadas.
    await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
    await page.reload();
    await expect(page.locator('.painel-trilho')).toBeVisible();

    // 73 horas depois, ainda sem servidor: não abre com dados antigos e explica o motivo.
    await page.clock.install({ time: Date.now() + 73 * 3_600_000 });
    await page.reload();
    await expect(page.getByText(/mais de 72 horas sem falar com o servidor/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Conecte-se à internet' })).toBeVisible();
    await expect(page.locator('.painel-trilho')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/novidades/licenca-vencida.png' });
    await page.unroute('**/api/**');
  });

  test('sair da conta apaga os dados da loja do computador e mantém os pedidos ainda não enviados', async ({
    page
  }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await expect(page.locator('.painel-trilho')).toBeVisible();
    const loja = String(sessao.user.businessId);
    await page.evaluate((id) => {
      window.localStorage.setItem(`deliverydq_pdv_${id}_orders_cache`, '[{"cliente":"Ana"}]');
      window.localStorage.setItem(`deliverydq_pdv_${id}_offline_queue`, '[{"pendente":true}]');
      window.localStorage.setItem(`deliverydq_thermal_printer_${id}`, '{"largura":80}');
    }, loja);
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('deliverydq_offline_license')))
      .toBeTruthy();

    // No celular, a conta fica no trilho, que começa fechado.
    const abrirMenu = page.getByRole('button', { name: 'Abrir menu' });
    if (await abrirMenu.isVisible()) {
      await abrirMenu.click();
      // A conta fica no fim do trilho.
      await page.locator('.trilho-avatar').scrollIntoViewIfNeeded();
    }
    await page.locator('.trilho-avatar').click();
    await page
      .getByRole('dialog', { name: 'Opções da conta' })
      .getByRole('button', { name: 'Sair', exact: true })
      .click();
    await expect(page).toHaveURL(/\/login/);
    const restou = await page.evaluate((id) => {
      const ler = (chave: string) => window.localStorage.getItem(chave);
      return {
        copiaDePedidos: ler(`deliverydq_pdv_${id}_orders_cache`),
        filaOffline: ler(`deliverydq_pdv_${id}_offline_queue`),
        impressora: ler(`deliverydq_thermal_printer_${id}`),
        licenca: ler('deliverydq_offline_license'),
        sessao: ler('deliverydq_session')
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

  test('a tabela de planos fica vazia: sem nomes, sem valores e sem pagamento', async ({ page }) => {
    await iniciarSessao(page, sessao);
    await page.goto('/planos');
    const tabela = page.getByRole('region', { name: 'Tabela de planos' });
    await expect(tabela.getByRole('cell', { name: 'Gestor de pedidos' })).toBeVisible();
    await expect(tabela.getByRole('columnheader', { name: 'Plano a definir' })).toHaveCount(3);
    await expect(page.getByText(/R\$/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Pagar/ })).toHaveCount(0);
  });
});
