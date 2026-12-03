import type { Page } from '@playwright/test';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';
import { PLANOS_PUBLICADOS } from '../../src/config/recursos';

/**
 * Administração → Assinaturas (filtros, pizza, LEDs e resultado do mês) e Equipe (tornar administrador com um
 * clique). A conta de demonstração não ativa a verificação em duas etapas, então o painel recebe respostas
 * prontas do servidor (as regras de acesso estão nos testes de server/routes/equipeInterna.test.ts).
 */
/** Datas a partir de agora: "a cobrar" e "lojas paradas" dependem do dia de hoje. */
const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();
const conta = (id: string, situation: 'active' | 'trial' | 'inactive', extra: Record<string, unknown> = {}) => ({
  id,
  name: `Dono ${id}`,
  email: `${id}@exemplo.com`,
  businessName: `Loja ${id}`,
  createdAt: '2026-09-01T00:00:00.000Z',
  situation,
  planId: null,
  pixel: false,
  traffic: false,
  monthlyBrl: 0,
  lastOrderAt: daqui(-1),
  ...extra
});
function mes(
  month: string,
  valores: {
    revenueBrl: number;
    aiCostBrl: number;
    aiCostProjectedBrl: number;
    profitBrl: number;
    ativas: number;
    closed?: boolean;
  }
) {
  const { ativas, closed = true, ...resto } = valores;
  return { month, ...resto, fixedCostsBrl: 89.9, accounts: { active: ativas, trial: 0, inactive: 0 }, closed };
}
const assinaturas = {
  month: '2026-11',
  monthElapsed: 0.9,
  usdBrl: 5.5,
  counts: { active: 4, trial: 2, inactive: 2 },
  accounts: [
    conta('ana', 'active', {
      planId: 'essential',
      pixel: true,
      monthlyBrl: 129.9,
      billing: 'card',
      endsAt: daqui(30)
    }),
    conta('bia', 'active', { planId: 'crm', monthlyBrl: 169.9, billing: 'manual', endsAt: daqui(20) }),
    conta('caio', 'active', {
      planId: 'crm',
      traffic: true,
      monthlyBrl: 919.9,
      billing: 'card',
      endsAt: daqui(12)
    }),
    conta('dani', 'active', {
      planId: 'crm_ai',
      monthlyBrl: 299.9,
      billing: 'card_cancelled',
      endsAt: daqui(25)
    }),
    // Teste acabando em 2 dias e sem nenhum pedido: aparece em "a cobrar" e em "lojas paradas".
    conta('edu', 'trial', { trialEndsAt: daqui(2), phone: '5521999990000', lastOrderAt: undefined }),
    conta('fabi', 'trial', { trialEndsAt: daqui(18) }),
    conta('gil', 'inactive', { reason: 'trial_ended', trialEndsAt: '2026-10-01T15:00:00.000Z' }),
    conta('hel', 'inactive', { reason: 'expired', planId: 'essential', endsAt: '2026-11-10T00:00:00.000Z' })
  ],
  categories: [
    { id: 'essential', name: 'Essencial', price: 99.9, active: 1, ever: 3, revenueBrl: 99.9 },
    { id: 'crm', name: 'CRM', price: 169.9, active: 2, ever: 2, revenueBrl: 339.8 },
    { id: 'crm_ai', name: 'CRM AI', price: 299.9, active: 1, ever: 1, revenueBrl: 299.9 },
    { id: 'meta_pixel', name: 'Pixel da Meta', price: 30, active: 1, ever: 2, revenueBrl: 30 },
    { id: 'traffic_management', name: 'Gestão de tráfego pago', price: 750, active: 1, ever: 1, revenueBrl: 750 }
  ],
  revenueBrl: 1519.6,
  aiCostBrl: 41.4,
  aiCostProjectedBrl: 46,
  fixedCosts: [{ id: 'servidor', name: 'Servidor (Hostinger)', monthlyBrl: 89.9 }],
  fixedCostsBrl: 89.9,
  profitBrl: 1383.7,
  funnel: [
    { month: '2026-10', newAccounts: 3, trialsEnded: 2, trialsConverted: 1, firstPayments: 1, lost: 0 },
    { month: '2026-11', newAccounts: 2, trialsEnded: 1, trialsConverted: 1, firstPayments: 2, lost: 1 }
  ],
  externalIncome: [
    {
      id: 'f1',
      receivedOn: '2026-11-20',
      description: 'Tráfego da Loja bia',
      category: 'traffic_management',
      amountBrl: 750,
      createdAt: '2026-11-20T15:00:00.000Z'
    }
  ],
  // Setembro deu prejuízo, outubro fechou com lucro e novembro está em andamento.
  history: [
    mes('2026-09', { revenueBrl: 99.9, aiCostBrl: 20, aiCostProjectedBrl: 20, profitBrl: -10, ativas: 1 }),
    mes('2026-10', { revenueBrl: 609.6, aiCostBrl: 40.2, aiCostProjectedBrl: 40.2, profitBrl: 479.5, ativas: 3 }),
    mes('2026-11', {
      revenueBrl: 1519.6,
      aiCostBrl: 41.4,
      aiCostProjectedBrl: 46,
      profitBrl: 1383.7,
      ativas: 4,
      closed: false
    })
  ]
};

async function abrirAdministracao(page: Page) {
  await page.route('**/api/admin/me', (route) =>
    route.fulfill({
      json: {
        name: 'Administrador',
        email: 'adm@exemplo.com',
        role: 'admin',
        areas: ['plans', 'stores', 'support', 'errors-front', 'errors-back', 'database', 'staff']
      }
    })
  );
  await page.route('**/api/access/admin/users', (route) => route.fulfill({ json: { users: [] } }));
  await page.route('**/api/access/admin/subscriptions', (route) => route.fulfill({ json: assinaturas }));
  await page.route('**/api/admin/audit', (route) => route.fulfill({ json: { entries: [] } }));
  // Números do menu lateral: chamados abertos e erros recentes.
  await page.route('**/api/admin/support', (route) => route.fulfill({ json: { tickets: [] } }));
  // Cupons dos planos e pesquisa de satisfação.
  await page.route('**/api/access/admin/plan-coupons', (route) => route.fulfill({ json: { coupons: [] } }));
  await page.route('**/api/access/admin/nps', (route) =>
    route.fulfill({
      json: {
        answers: 2,
        promoters: 1,
        passives: 0,
        detractors: 1,
        nps: 0,
        responses: [
          { id: 'n1', businessName: 'Loja ana', score: 10, comment: 'Ótimo', createdAt: '2026-11-20T15:00:00.000Z' },
          { id: 'n2', businessName: 'Loja bia', score: 4, createdAt: '2026-11-21T15:00:00.000Z' }
        ]
      }
    })
  );
  await page.route('**/api/errors', (route) => route.fulfill({ json: [] }));
  await page.goto('/central');
}

for (const tema of ['light', 'dark'] as const) {
  test(`administração: assinaturas com filtros, pizza, LEDs e lucro real (${tema})`, async ({
    page,
    request
  }, info) => {
    test.skip(!PLANOS_PUBLICADOS, 'Assinaturas ficam fora da Central enquanto o modelo é só comissão.');
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao, tema);
    let custosSalvos: unknown = null;
    await page.route('**/api/access/admin/fixed-costs', async (route) => {
      custosSalvos = route.request().postDataJSON();
      const { items } = custosSalvos as { items: { id?: string; name: string; monthlyBrl: number }[] };
      await route.fulfill({
        json: { fixedCosts: items.map((item, indice) => ({ ...item, id: item.id ?? `novo-${indice}` })) }
      });
    });
    await abrirAdministracao(page);
    await page
      .getByRole('navigation', { name: 'Seções da administração' })
      .getByRole('button', { name: 'Assinaturas' })
      .click();

    const painel = page.getByRole('region', { name: 'Assinaturas' });
    await expect(painel.locator('.adm-numeros').getByText('R$ 1.519,60')).toBeVisible();
    await expect(painel.getByText('Lucro real do mês')).toBeVisible();
    await expect(painel.locator('.adm-numeros').getByText('R$ 1.383,70')).toBeVisible();

    // Filtros com a contagem: inativas mostra só as duas.
    const filtros = painel.getByRole('group', { name: 'Filtrar contas pela situação da assinatura' });
    const contas = painel.getByRole('table', { name: 'Contas' }).locator('tbody tr');
    await expect(filtros.getByRole('button', { name: /Todas 8/ })).toHaveAttribute('aria-pressed', 'true');
    await filtros.getByRole('button', { name: /Inativas 2/ }).click();
    await expect(contas).toHaveCount(2);
    await expect(painel.getByText('Teste acabou em 01/10/2026 sem assinar')).toBeVisible();
    await filtros.getByRole('button', { name: /Ativas 4/ }).click();
    await expect(contas).toHaveCount(4);
    await expect(contas.first()).toContainText('R$ 919,90');

    // Pizza dos planos ativos e LEDs por categoria.
    const pizza = painel.locator('figure.crm-pizza');
    await expect(pizza.locator('.crm-pizza-number')).toHaveText('4');
    await expect(pizza.locator('li', { hasText: 'CRM' }).first()).toContainText('50%');
    await expect(painel.locator('.adm-leds .crm-som-col').first()).toHaveAttribute(
      'title',
      'Essencial: 1 ativa de 3 que já assinaram'
    );

    // Resultado em cascata: receita, IA, servidor e o lucro.
    const cascata = painel.locator('.adm-cascata');
    await expect(cascata.locator('li.is-lucro')).toContainText('R$ 1.383,70');
    await expect(cascata.locator('li.is-custo').first()).toContainText('−R$ 46,00');

    // Histórico mês a mês: uma coluna por mês, a de novembro parcial; a tabela vem do mais novo ao mais antigo.
    const historico = painel.locator('figure.adm-historico');
    await expect(historico.locator('.adm-historico-mes')).toHaveCount(3);
    await expect(historico.locator('.adm-historico-mes.is-parcial')).toHaveText(/nov\/26\s*parcial/);
    await expect(historico.locator('.adm-historico-mes').first()).toHaveAttribute('title', /prejuízo de R\$\s10,00/);
    await expect(historico.locator('.adm-historico-coluna .is-prejuizo')).toHaveCount(1);
    const meses = historico.getByRole('table', { name: 'Resultado de cada mês' }).locator('tbody tr');
    await expect(meses).toHaveCount(3);
    await expect(meses.first()).toContainText('novembro de 2026');
    await expect(meses.first()).toContainText('Até agora');
    await expect(meses.first()).toContainText('R$ 1.383,70');
    await expect(meses.last().locator('td.adm-negativo')).toHaveText('-R$ 10,00');

    // A cobrar: o teste do Edu acaba em 2 dias; o botão abre o WhatsApp com a mensagem pronta.
    const cobrar = painel.getByRole('region', { name: 'A cobrar' });
    await expect(cobrar.locator('li')).toHaveCount(1);
    await expect(cobrar.locator('li')).toContainText('Teste grátis acaba');
    await expect(cobrar.getByRole('link', { name: 'Chamar no WhatsApp' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\/5521999990000\?text=/
    );
    // Conversão: mês passado e este mês.
    const conversao = painel.getByRole('region', { name: 'Conversão e cancelamentos' });
    await expect(conversao.locator('dl')).toHaveCount(2);
    await expect(conversao.locator('dl').last()).toContainText('Novembro (até agora)');
    // Lojas paradas: o Edu nunca recebeu pedido.
    await expect(painel.getByRole('region', { name: 'Lojas paradas' })).toContainText('Nunca recebeu pedido');
    // Recebimentos fora do sistema: o tráfego lançado aparece na lista.
    await expect(painel.getByRole('form', { name: 'Recebimentos fora do sistema' })).toContainText(
      'Tráfego da Loja bia'
    );
    // Planilha das contas.
    const baixando = page.waitForEvent('download');
    await painel.getByRole('button', { name: 'Baixar contas (planilha)' }).click();
    expect((await baixando).suggestedFilename()).toBe('deliverydq-contas-2026-11.csv');

    // Custos fixos: acrescenta o domínio e salva.
    const custos = painel.getByRole('form', { name: 'Custos fixos do mês' });
    await custos.getByRole('button', { name: 'Adicionar custo' }).click();
    await custos.getByPlaceholder('Ex.: Servidor (Hostinger)').last().fill('Domínio');
    await custos.getByPlaceholder('R$ 0,00').last().fill('5,90');
    await custos.getByRole('button', { name: 'Salvar custos' }).click();
    await expect(custos.getByRole('status')).toHaveText('Custos salvos.');
    expect(custosSalvos).toEqual({
      items: [
        { id: 'servidor', name: 'Servidor (Hostinger)', monthlyBrl: 89.9 },
        { name: 'Domínio', monthlyBrl: 5.9 }
      ]
    });

    await page.waitForTimeout(900);
    if (process.env.E2E_CAPTURAS)
      await painel.screenshot({
        path: `${process.env.E2E_CAPTURAS}/${info.project.name}-${tema}-admin-assinaturas.png`
      });
  });
}

test('equipe: o administrador torna outra pessoa administradora com um clique (e desfaz)', async ({
  page,
  request
}, info) => {
  const sessao = await entrarPelaApi(request);
  await iniciarSessao(page, sessao);
  const principal = {
    id: 'eu',
    name: 'Dono do sistema',
    email: 'dono@exemplo.com',
    role: 'admin',
    adminSource: 'server',
    createdAt: '2026-01-01T00:00:00.000Z',
    senhaProvisoria: false
  };
  let carla: Record<string, unknown> = {
    id: 'carla',
    name: 'Carla Exemplo',
    email: 'carla@exemplo.com',
    role: 'attendant',
    staffRole: 'attendant',
    createdAt: '2026-11-01T00:00:00.000Z',
    senhaProvisoria: false
  };
  // A Central abre na Visão geral e conta a fila da rede: dados simulados, como o resto do painel neste teste.
  const zero = { pedidos: 0, vendas: 0, comissao: 0 };
  await page.route('**/api/marketplace/admin/visao-geral', (route) =>
    route.fulfill({
      json: {
        comissaoPercentual: 12,
        hoje: zero,
        semana: zero,
        mes: zero,
        serie: [],
        lojas: { cadastradas: 0, noApp: 0, abertasAgora: 0, semPedidoNaSemana: 0 },
        rede: { emAnalise: 0, aprovados: 0 }
      }
    })
  );
  await page.route('**/api/admin/rede/entregadores**', (route) =>
    route.fulfill({ json: { contagem: { em_analise: 0 }, lista: [] } })
  );
  await page.route('**/api/admin/staff', (route) => route.fulfill({ json: { staff: [principal, carla] } }));
  await page.route('**/api/admin/staff/carla/admin', async (route) => {
    carla =
      route.request().method() === 'POST'
        ? {
            ...carla,
            role: 'admin',
            adminSource: 'panel',
            adminGrantedAt: '2026-11-28T12:00:00.000Z',
            adminGrantedBy: 'dono@exemplo.com'
          }
        : { ...carla, role: 'attendant', adminSource: undefined };
    await route.fulfill({ json: { staff: carla } });
  });
  await abrirAdministracao(page);
  await page
    .getByRole('navigation', { name: 'Seções da administração' })
    .getByRole('button', { name: 'Equipe' })
    .click();

  const cartaoCarla = page.locator('.admin-user', { hasText: 'carla@exemplo.com' });
  await cartaoCarla.getByRole('button', { name: 'Tornar administrador' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Carla Exemplo agora é administrador' })).toBeVisible();
  await expect(cartaoCarla.getByText('Administrador', { exact: true })).toBeVisible();
  await expect(cartaoCarla.getByRole('button', { name: 'Tirar de administrador' })).toBeVisible();
  // O principal não tem botão para tirar: ninguém tira o acesso dele pelo painel.
  const cartaoPrincipal = page.locator('.admin-user', { has: page.getByText('Dono do sistema', { exact: true }) });
  await expect(
    cartaoPrincipal.getByText('Administrador principal: ninguém tira este acesso pelo painel.')
  ).toBeVisible();
  await expect(cartaoPrincipal.getByRole('button')).toHaveCount(0);
  if (process.env.E2E_CAPTURAS)
    await page.screenshot({
      path: `${process.env.E2E_CAPTURAS}/${info.project.name}-admin-equipe.png`,
      fullPage: true
    });

  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(cartaoCarla.getByRole('button', { name: 'Tornar administrador' })).toBeVisible();
});
