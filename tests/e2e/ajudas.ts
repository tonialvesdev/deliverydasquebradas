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

/** Nome de cada módulo no trilho do painel (o gestor de pedidos aparece como "Pedidos"). */
const NO_TRILHO: Record<string, string> = { 'Gestor de pedidos': 'Pedidos' };

/** Abre um módulo pelo trilho de ícones do painel (no celular, abre o trilho antes). */
export async function abrirModulo(page: Page, nome: string) {
  // Espera o painel montar: antes disso o botão do menu (só no celular) ainda não existe.
  await expect(page.locator('.painel-trilho')).toBeAttached();
  const menu = page.getByRole('button', { name: 'Abrir menu' });
  if (await menu.isVisible()) await menu.click();
  await page
    .locator('.trilho-itens')
    .getByRole('button', { name: NO_TRILHO[nome] ?? nome, exact: true })
    .click();
}

/** Abre o painel já logado e vai para o gestor de pedidos. */
export async function abrirGestor(page: Page) {
  await page.goto('/dashboard');
  await abrirModulo(page, 'Gestor de pedidos');
  await expect(page.getByRole('heading', { level: 1, name: 'Gestor de pedidos', exact: true })).toBeVisible();
}

/**
 * Cria um pedido de retirada pela API (o gestor só recebe pedidos: quem pede é o cliente) com o primeiro item
 * disponível do cardápio. O pedido aparece no quadro sozinho.
 */
export async function criarPedido(
  request: APIRequestContext,
  sessao: Sessao,
  cliente: string,
  extra: Record<string, unknown> = {}
) {
  const loja = await lojaDemo(request, sessao);
  const resposta = await request.post('/api/storefront/orders', {
    headers: { 'x-session-token': sessao.token },
    data: {
      customerName: cliente,
      customerPhone: '21988887777',
      fulfillment: 'pickup',
      items: [{ productId: loja.produto.id, name: loja.produto.name, quantity: 1, unitPrice: loja.produto.price }],
      deliveryFee: 0,
      paymentLabel: 'Dinheiro',
      ...extra
    }
  });
  expect(resposta.ok(), 'criar o pedido de teste').toBeTruthy();
  return (await resposta.json()) as { id: string; orderNumber: number };
}

/** Cartão de um pedido no quadro do gestor, pelo nome do cliente. */
export const cartaoDoPedido = (page: Page, cliente: string) =>
  page.locator('[data-pdv-order]').filter({ hasText: cliente });

/** Coluna de uma etapa do quadro. */
export const colunaDaEtapa = (page: Page, etapa: 'waiting' | 'preparing' | 'ready' | 'delivery' | 'finished') =>
  page.locator(`.gestor-coluna.is-${etapa}`);

/** No celular as colunas ficam lado a lado com rolagem: traz a coluna da etapa para a tela. */
export async function irParaEtapa(page: Page, etapa: 'waiting' | 'preparing' | 'ready' | 'delivery' | 'finished') {
  await colunaDaEtapa(page, etapa).scrollIntoViewIfNeeded();
}
