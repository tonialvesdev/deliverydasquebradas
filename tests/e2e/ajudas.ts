import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from './fixtures';

/** Conta de demonstração criada pelo servidor de teste (HABILITAR_DEMO=1). */
export const DEMO = { email: 'demo@deliverydq.ai', password: 'deliverydq2026' };

export type Sessao = { token: string; user: Record<string, unknown> };

/** Entra pela API (sem passar pela tela de login). Tenta algumas vezes: o servidor acabou de subir. */
export async function entrarPelaApi(request: APIRequestContext): Promise<Sessao> {
  let ultimo = 0;
  for (let tentativa = 0; tentativa < 20; tentativa++) {
    const resposta = await request.post('/api/auth/login', { data: DEMO });
    ultimo = resposta.status();
    if (resposta.ok()) {
      const sessao = (await resposta.json()) as Sessao;
      // Aceite automático desligado na loja (o servidor decide): o pedido novo espera na primeira etapa.
      await request.put('/api/storefront/settings', {
        headers: { 'x-session-token': sessao.token },
        data: { autoAcceptOrders: false }
      });
      return sessao;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Não foi possível entrar com a conta demo (HTTP ${ultimo}).`);
}

/**
 * Deixa o navegador já logado como a conta demo e com o tema escolhido, antes de qualquer tela abrir.
 * Só vale na primeira abertura de cada aba (um recarregamento não desfaz o que o teste mudou).
 */
export async function iniciarSessao(page: Page, sessao: Sessao, tema: 'light' | 'dark' = 'light') {
  await page.addInitScript(
    ([valor, temaInicial, chaveAceite]) => {
      try {
        if (window.sessionStorage.getItem('e2e-iniciado')) return;
        window.sessionStorage.setItem('e2e-iniciado', '1');
        window.localStorage.setItem('deliverydq_session', valor);
        window.localStorage.setItem('deliverydq-theme', temaInicial);
        // Aceite automático desligado: o pedido novo espera na primeira etapa, como o teste precisa.
        window.localStorage.setItem(chaveAceite, 'false');
      } catch {
        /* armazenamento indisponível */
      }
    },
    [
      JSON.stringify({ ...sessao.user, token: sessao.token }),
      tema,
      `deliverydq_pdv_${String(sessao.user.businessId)}_auto_accept`
    ] as const
  );
}

/** Só o tema, para páginas públicas. */
export async function definirTema(page: Page, tema: 'light' | 'dark') {
  await page.addInitScript((valor) => {
    try {
      window.localStorage.setItem('deliverydq-theme', valor);
    } catch {
      /* armazenamento indisponível */
    }
  }, tema);
}

export type Loja = { slug: string; produto: { id: string; name: string; price: number } };

/** Dados do cardápio da conta demo, garantindo que a loja esteja aceitando pedidos. */
export async function lojaDemo(request: APIRequestContext, sessao: Sessao): Promise<Loja> {
  const cabecalho = { 'x-session-token': sessao.token };
  const catalogo = await request.get('/api/storefront', { headers: cabecalho });
  expect(catalogo.ok()).toBeTruthy();
  const dados = await catalogo.json();
  const salvo = await request.put('/api/storefront/settings', {
    headers: cabecalho,
    data: { ...dados.settings, acceptingOrders: true }
  });
  expect(salvo.ok(), 'abrir a loja para pedidos').toBeTruthy();
  const produto = (
    dados.products as { id: string; name: string; price: number; available: boolean; optionGroups?: unknown[] }[]
  ).find((item) => item.available && !item.optionGroups?.length);
  if (!produto) throw new Error('A conta demo não tem produto disponível sem complementos.');
  return { slug: dados.settings.slug as string, produto };
}

/** Pedidos da loja (para conferir o que chegou ao servidor). */
export async function pedidosDaLoja(request: APIRequestContext, sessao: Sessao) {
  const resposta = await request.get('/api/storefront/orders', { headers: { 'x-session-token': sessao.token } });
  expect(resposta.ok()).toBeTruthy();
  return (await resposta.json()) as {
    id: string;
    orderNumber: number;
    customerName: string;
    status: string;
    externalId?: string;
  }[];
}

/** Abre um módulo pelo cartão da tela Início do painel. */
export async function abrirModulo(page: Page, nome: string) {
  await page
    .locator('.home-card-open')
    .filter({ has: page.locator('strong', { hasText: new RegExp(`^${nome.replace(/[()]/g, '\\$&')}$`) }) })
    .click();
}

/** Abre o painel já logado e vai para o PDV. */
export async function abrirPdv(page: Page) {
  await page.goto('/dashboard');
  await abrirModulo(page, 'PDV');
  await expect(page.getByRole('heading', { name: 'PDV', exact: true })).toBeVisible();
}

/**
 * No PDV, cria um pedido de retirada no balcão com o primeiro item do cardápio.
 * Termina de volta no quadro de pedidos.
 */
export async function criarPedidoNoBalcao(page: Page, cliente: string) {
  await page.locator('.pdv-new-order').click();
  await expect(page.getByRole('heading', { name: 'Novo pedido', exact: true })).toBeVisible();
  await page.locator('.pdv-product-card').first().click();
  await page.getByPlaceholder('Ex.: Maria Silva').fill(cliente);
  await page.locator('.pdv-fulfillment').getByRole('button', { name: 'Retirada' }).click();
  await page.locator('.pdv-create-order').click();
  await expect(page.getByRole('heading', { name: 'PDV', exact: true })).toBeVisible();
}

/** Cartão de um pedido no quadro do PDV, pelo nome do cliente. */
export const cartaoDoPedido = (page: Page, cliente: string) =>
  page.locator('[data-pdv-order]').filter({ hasText: cliente });

/** No celular o quadro mostra uma etapa por vez: troca pela aba (no desktop as abas nem aparecem). */
export async function irParaEtapa(page: Page, etapa: 'waiting' | 'preparing' | 'delivery' | 'finished') {
  const aba = page.locator(`.pdv-tabs button.${etapa}`);
  if (await aba.isVisible()) await aba.click();
}
