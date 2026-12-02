import { abrirGestor, abrirModulo, entrarPelaApi, iniciarSessao, type Sessao } from './ajudas';
import { expect, test } from './fixtures';

let sessao: Sessao;
test.beforeAll(async ({ request }) => {
  sessao = await entrarPelaApi(request);
});

// Falhas de rede provocadas de propósito aparecem no console do navegador.
const REDE_CAIDA = /net::ERR_|Failed to load resource|Failed to fetch|NetworkError|Load failed/i;

test.describe('gestor de pedidos sem conexão', () => {
  test('depois da primeira visita, o painel e o gestor de pedidos abrem sem internet (service worker e módulos carregados sob demanda)', async ({
    page,
    context,
    errosDoNavegador
  }) => {
    errosDoNavegador.ignorar(REDE_CAIDA);
    await iniciarSessao(page, sessao);
    await abrirGestor(page); // baixa o módulo do gestor e guarda as respostas da API para uso sem conexão

    // O service worker guarda todos os .js/.css do build, inclusive os módulos carregados sob demanda.
    const faltando = await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      const modelo = await (await fetch('/sw.js', { cache: 'no-store' })).text();
      const lista = JSON.parse(/const PRECACHE = (\[.*?\]);/s.exec(modelo)![1]) as string[];
      const limite = Date.now() + 30_000;
      let ausentes = lista;
      while (Date.now() < limite) {
        const nomes = (await caches.keys()).filter((nome) => nome.startsWith('deliverydq-app-'));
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
    await expect(page.locator('.painel-trilho')).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.painel-trilho')).toBeVisible();
    await abrirModulo(page, 'Gestor de pedidos');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
    await expect(page.locator('.gestor-coluna.is-waiting')).toBeVisible();
    await context.setOffline(false);
  });
});
