import {
  abrirModulo,
  abrirPdv,
  cartaoDoPedido,
  criarPedidoNoBalcao,
  entrarPelaApi,
  iniciarSessao,
  irParaEtapa,
  pedidosDaLoja,
  type Sessao
} from './ajudas';
import { expect, test } from './fixtures';

let sessao: Sessao;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
});

// Falhas de rede provocadas de propósito aparecem no console do navegador.
const REDE_CAIDA = /net::ERR_|Failed to load resource|Failed to fetch|NetworkError|Load failed/i;

test.describe('PDV sem conexão', () => {
  test('pedido feito sem rede fica "Aguardando envio" e sobe sozinho, sem duplicar', async ({
    page,
    request,
    errosDoNavegador
  }) => {
    errosDoNavegador.ignorar(REDE_CAIDA);
    const cliente = `Sem Internet ${Date.now()}`;
    await iniciarSessao(page, sessao);
    await abrirPdv(page);
    // Espera o catálogo do PDV carregar com a rede ainda de pé: sem ele não há o que vender.
    await page.locator('.pdv-new-order').click();
    await expect(page.locator('.pdv-product-card').first()).toBeVisible();

    // Bloqueia toda a API (o navegador continua "online", como num Wi-Fi sem sinal).
    await page.route('**/api/**', (rota) => rota.abort('internetdisconnected'));

    await page.locator('.pdv-product-card').first().click();
    await page.getByPlaceholder('Ex.: Maria Silva').fill(cliente);
    await page.locator('.pdv-fulfillment').getByRole('button', { name: 'Retirada' }).click();
    await page.locator('.pdv-create-order').click();

    await irParaEtapa(page, 'waiting');
    const cartao = cartaoDoPedido(page, cliente);
    await expect(cartao).toBeVisible();
    await expect(cartao.getByText('Aguardando envio')).toBeVisible();
    expect((await pedidosDaLoja(request, sessao)).filter((pedido) => pedido.customerName === cliente)).toHaveLength(0);

    // A rede volta: o pedido sobe sozinho e o aviso some.
    await page.unroute('**/api/**');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect
      .poll(
        async () => (await pedidosDaLoja(request, sessao)).filter((pedido) => pedido.customerName === cliente).length,
        { timeout: 45_000, intervals: [1000] }
      )
      .toBe(1);
    await expect(cartaoDoPedido(page, cliente).getByText('Aguardando envio')).toHaveCount(0, { timeout: 30_000 });

    // Dá tempo de qualquer reenvio extra acontecer e confere que continua um só.
    await page.waitForTimeout(3000);
    expect((await pedidosDaLoja(request, sessao)).filter((pedido) => pedido.customerName === cliente)).toHaveLength(1);
    await expect(cartaoDoPedido(page, cliente)).toHaveCount(1);
  });

  test('depois da primeira visita, o painel e o PDV abrem sem internet (service worker e módulos carregados sob demanda)', async ({
    page,
    context,
    errosDoNavegador
  }) => {
    errosDoNavegador.ignorar(REDE_CAIDA);
    await iniciarSessao(page, sessao);
    await abrirPdv(page); // baixa o módulo do PDV e guarda as respostas da API para uso sem conexão

    // O service worker guarda todos os .js/.css do build, inclusive os módulos carregados sob demanda.
    const faltando = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      const modelo = await (await fetch('/sw.js', { cache: 'no-store' })).text();
      const lista = JSON.parse(/const PRECACHE = (\[.*?\]);/s.exec(modelo)![1]) as string[];
      const limite = Date.now() + 30_000;
      let ausentes = lista;
      while (Date.now() < limite) {
        const nomes = (await caches.keys()).filter((nome) => nome.startsWith('maispedido-app-'));
        const guardados = new Set<string>();
        for (const nome of nomes)
          for (const pedido of await (await caches.open(nome)).keys()) guardados.add(new URL(pedido.url).pathname);
        ausentes = lista.filter((arquivo) => !guardados.has(arquivo));
        if (!ausentes.length) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      return ausentes;
    });
    expect(faltando, 'arquivos do build que o service worker não guardou').toEqual([]);

    // Recarrega uma vez para a página passar a ser controlada pelo service worker, e então corta a rede.
    await page.goto('/dashboard');
    await expect(page.locator('.home-launcher')).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.home-launcher')).toBeVisible();
    await abrirModulo(page, 'Pedidos (PDV)');
    await expect(page.getByRole('heading', { name: 'PDV', exact: true })).toBeVisible();
    await expect(page.locator('.pdv-new-order')).toBeVisible();
    await context.setOffline(false);
  });
});
