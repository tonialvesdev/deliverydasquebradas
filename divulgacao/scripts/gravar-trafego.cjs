// Grava as telas reais para o vídeo de tráfego pago (ROTEIRO-TRAFEGO-PAGO.md), num servidor temporário com uma
// pasta de dados vazia. Preenche a conta de demonstração pela API real. Nunca toca nos dados reais.
// Como usar: npm run build && npm run build:server, depois node divulgacao/scripts/gravar-trafego.cjs
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { chromium } = require('@playwright/test');

const RAIZ = path.resolve(__dirname, '../..');
const CLIPES = path.join(RAIZ, 'divulgacao/video/clipes-trafego');
const PORTA = process.env.E2E_PORT || '3692';
const BASE = `http://localhost:${PORTA}`;
const DEMO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/demo-account.json'), 'utf8'));

// Nota de Novidades mais recente: marcada como vista, para a janela não abrir por cima da gravação.
const NOVIDADE = /id: '([^']+)'/.exec(fs.readFileSync(path.join(RAIZ, 'src/config/novidades.ts'), 'utf8'))[1];

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-trafego-'));

function subirServidor(diasAtras) {
  return spawn(process.execPath, ['-r', path.join(__dirname, 'relogio-deslocado.cjs'), 'dist-server/index.cjs'], {
    cwd: RAIZ,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: PORTA,
      NODE_ENV: 'production',
      HABILITAR_DEMO: '1',
      ADMIN_EMAILS: DEMO.email,
      SESSION_SECRET: 'segredo-temporario-do-video-0123456789abcdef',
      MAISPEDIDO_DATA_DIR: path.join(pasta, 'data'),
      MAISPEDIDO_WEB_DIR: path.join(RAIZ, 'dist'),
      // Arquivos que não existem: o servidor do vídeo não herda chaves nem segredos da máquina.
      MAISPEDIDO_ENV_FILE: path.join(pasta, 'nao-existe.env'),
      MAISPEDIDO_SESSION_SECRET_FILE: path.join(pasta, 'segredo-de-sessao'),
      ANTHROPIC_API_KEY: '',
      MP_DIAS_ATRAS: String(diasAtras)
    }
  });
}

async function comServidor(diasAtras, tarefa) {
  const servidor = subirServidor(diasAtras);
  try {
    for (let tentativa = 0; ; tentativa++) {
      try {
        if ((await fetch(`${BASE}/api/health`)).ok) break;
      } catch {
        /* ainda subindo */
      }
      if (tentativa > 100) throw new Error('O servidor temporário não subiu.');
      await esperar(200);
    }
    return await tarefa();
  } finally {
    const saiu = new Promise((resolve) => servidor.once('exit', resolve));
    servidor.kill();
    await saiu;
  }
}

async function api(metodo, rota, token, corpo) {
  const resposta = await fetch(`${BASE}${rota}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { 'x-session-token': token } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined
  });
  if (!resposta.ok) throw new Error(`${metodo} ${rota}: HTTP ${resposta.status} ${await resposta.text()}`);
  return resposta.status === 204 ? null : resposta.json();
}

const entrar = () => api('POST', '/api/auth/login', null, { email: DEMO.email, password: DEMO.password });

/** Nomes e telefones claramente de exemplo. Os dias montam as etapas do CRM (recorrente, em risco, inativo...). */
const CLIENTES = [
  { nome: 'Ana Exemplo', telefone: '11900000001', dias: [20, 10, 3] },
  { nome: 'Bruno Exemplo', telefone: '11900000002', dias: [45, 35] },
  { nome: 'Carla Exemplo', telefone: '11900000003', dias: [90, 2] },
  { nome: 'Diego Exemplo', telefone: '11900000004', dias: [70] },
  { nome: 'Elisa Exemplo', telefone: '11900000005', dias: [1] },
  { nome: 'Felipe Exemplo', telefone: '11900000006', dias: [25, 5] },
  { nome: 'Gabi Exemplo', telefone: '11900000007', dias: [40] },
  { nome: 'Heitor Exemplo', telefone: '11900000008', dias: [50, 38] },
  { nome: 'Iara Exemplo', telefone: '11900000009', dias: [12, 6] },
  { nome: 'Joel Exemplo', telefone: '11900000010', dias: [100] }
];

const simples = (produtos) =>
  produtos.filter(
    (produto) => produto.available && !produto.soldOut && !produto.optionGroups?.length && !produto.pizza
  );

function corpoPedido(cliente, produtos, indice, extra = {}) {
  const lista = simples(produtos);
  const produto = lista[indice % lista.length];
  return {
    customerName: cliente.nome,
    customerPhone: cliente.telefone,
    fulfillment: 'delivery',
    addressText: 'Rua de Exemplo, 100',
    paymentLabel: 'Pix',
    items: [{ productId: produto.id, name: produto.name, quantity: 1 + (indice % 2), unitPrice: produto.price }],
    ...extra
  };
}

async function preencherPassado() {
  const dias = [...new Set(CLIENTES.flatMap((cliente) => cliente.dias))].sort((a, b) => b - a);
  for (const dia of dias) {
    await comServidor(dia, async () => {
      const { token } = await entrar();
      const { products } = await api('GET', '/api/storefront', token);
      let indice = dia;
      for (const cliente of CLIENTES.filter((item) => item.dias.includes(dia))) {
        const pedido = await api('POST', '/api/storefront/orders', token, corpoPedido(cliente, products, indice++));
        await api('PATCH', `/api/storefront/orders/${pedido.id}`, token, { status: 'finished' });
      }
    });
    console.log(`Pedidos de ${dia} dias atrás registrados.`);
  }
}

async function preencherHoje(token, products) {
  const pedir = (cliente, indice, status, extra) =>
    api('POST', '/api/storefront/orders', token, corpoPedido(cliente, products, indice, extra)).then(async (pedido) => {
      if (status) await api('PATCH', `/api/storefront/orders/${pedido.id}`, token, { status });
      return pedido;
    });
  await pedir({ nome: 'Fernanda Exemplo', telefone: '11900000011' }, 1, 'finished');
  await pedir({ nome: 'Ivo Exemplo', telefone: '11900000012' }, 2, 'finished');
  await pedir({ nome: 'Julia Exemplo', telefone: '11900000013' }, 0, 'delivery');
  await pedir({ nome: 'Marcos Exemplo', telefone: '11900000014' }, 3, 'preparing', { fulfillment: 'pickup' });
  await pedir({ nome: 'Rafa Exemplo', telefone: '11900000015' }, 1, 'preparing', {
    fulfillment: 'table',
    tableNumber: 4
  });
  await pedir({ nome: 'Nina Exemplo', telefone: '11900000016' }, 2, null, { addressText: 'Avenida de Exemplo, 200' });
  await pedir({ nome: 'Otavio Exemplo', telefone: '11900000017' }, 0, 'preparing', {
    addressText: 'Travessa de Exemplo, 30'
  });
  // Entregadores de exemplo, com telefone fictício (o servidor do vídeo não tem WhatsApp ligado: nada é enviado).
  for (const [nome, phone] of [
    ['Leandro Exemplo', '11900000021'],
    ['Paulo Exemplo', '11900000022']
  ])
    await api('POST', '/api/couriers', token, {
      name: nome,
      phone,
      vehicle: 'moto',
      paymentPerDelivery: 5,
      active: true
    });
}

/** Grava a tela enquanto a tarefa roda (quadros JPEG com o tempo de cada um). */
async function gravar(pagina, nome, tarefa) {
  const destino = path.join(CLIPES, nome);
  fs.mkdirSync(destino, { recursive: true });
  const quadros = [];
  let ativo = true;
  const inicio = Date.now();
  const captura = (async () => {
    while (ativo) {
      const imagem = await pagina.screenshot({ type: 'jpeg', quality: 90, scale: 'device' });
      const arquivo = `${String(quadros.length).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(destino, arquivo), imagem);
      quadros.push({ t: Number(((Date.now() - inicio) / 1000).toFixed(3)), f: arquivo });
    }
  })();
  const marcas = {};
  try {
    await tarefa((rotulo) => (marcas[rotulo] = Number(((Date.now() - inicio) / 1000).toFixed(3))));
  } finally {
    ativo = false;
    await captura.catch(() => undefined);
  }
  const duracao = quadros.length ? quadros[quadros.length - 1].t : 0;
  console.log(`${nome}: ${quadros.length} quadros, ${duracao.toFixed(1)} s, marcas ${JSON.stringify(marcas)}`);
  return { nome, quadros, marcas };
}

/** Desktop 1600 × 900 (2400 px de largura, nítido na aproximação) ou celular 390 × 844 (1170 px). */
async function novaPagina(navegador, sessao, { publica = false, celular = false } = {}) {
  const contexto = await navegador.newContext({
    baseURL: BASE,
    viewport: celular ? { width: 390, height: 844 } : { width: 1600, height: 900 },
    deviceScaleFactor: celular ? 3 : 1.5,
    isMobile: celular,
    hasTouch: celular,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo'
  });
  await contexto.addInitScript(
    ([valor, chave, publicaAqui, usuario, novidade]) => {
      localStorage.setItem('maispedido-theme', 'dark');
      if (publicaAqui) return;
      localStorage.setItem('maispedido_session', valor);
      localStorage.setItem(chave, 'false');
      localStorage.setItem(`maispedido:novidades-vistas:${usuario}`, novidade);
    },
    [
      JSON.stringify({ ...sessao.user, token: sessao.token }),
      `maispedido_pdv_${String(sessao.user.businessId)}_auto_accept`,
      publica,
      sessao.user.id,
      NOVIDADE
    ]
  );
  return contexto.newPage();
}

const abrirModulo = (pagina, nome) =>
  pagina
    .locator('.home-card-open')
    .filter({ has: pagina.locator('strong', { hasText: new RegExp(`^${nome.replace(/[()]/g, '\\$&')}$`) }) })
    .click();

const cartao = (pagina, nome) => pagina.locator('[data-pdv-order]').filter({ hasText: nome });

async function gravarTudo(sessao, loja) {
  const navegador = await chromium.launch({ channel: 'chrome' });
  const clipes = [];
  try {
    // PDV: os pedidos andam pelo quadro.
    const pdv = await novaPagina(navegador, sessao);
    await pdv.goto('/dashboard');
    await abrirModulo(pdv, 'PDV');
    await cartao(pdv, 'Nina Exemplo').waitFor();
    await esperar(1000);
    clipes.push(
      await gravar(pdv, 'pdv', async (marca) => {
        await esperar(1200);
        marca('aceite');
        await cartao(pdv, 'Nina Exemplo')
          .getByRole('button', { name: /Aceitar pedido/ })
          .click();
        await esperar(1600);
        marca('pronto');
        await cartao(pdv, 'Marcos Exemplo')
          .locator('button')
          .filter({ hasText: /Pedido pronto|Pronto|Finalizar|Retirado|Saiu/i })
          .first()
          .click();
        await esperar(1600);
        marca('entregue');
        await cartao(pdv, 'Julia Exemplo')
          .locator('button')
          .filter({ hasText: /Finalizar|Entregue|Concluir/i })
          .first()
          .click();
        await esperar(2000);
      })
    );

    // Entregador: o capacete na comanda de entrega. O aviso de WhatsApp desligado (do servidor de gravação)
    // não entra no vídeo: a lista fecha logo depois da escolha, e o corte usa só os quadros marcados.
    await pdv.reload();
    await cartao(pdv, 'Otavio Exemplo').waitFor();
    await esperar(1000);
    clipes.push(
      await gravar(pdv, 'entregador', async (marca) => {
        await esperar(900);
        marca('abre');
        await cartao(pdv, 'Otavio Exemplo').getByRole('button', { name: 'Escolher o entregador' }).click();
        await pdv.getByRole('menu', { name: 'Entregador do pedido' }).waitFor();
        await esperar(1400);
        marca('escolhe');
        await pdv
          .getByRole('menu', { name: 'Entregador do pedido' })
          .getByRole('menuitemradio', { name: /Leandro Exemplo/ })
          .click();
        await pdv.keyboard.press('Escape');
        await pdv.getByRole('menu', { name: 'Entregador do pedido' }).waitFor({ state: 'hidden' });
        marca('fechou');
        await esperar(2200);
      })
    );
    await pdv.context().close();

    // Cardápio no celular e cozinha ao mesmo tempo: o mesmo pedido, nas duas telas.
    const cozinha = await novaPagina(navegador, sessao);
    await cozinha.goto('/dashboard');
    await abrirModulo(cozinha, 'Cozinha');
    await cozinha.getByRole('heading', { name: 'Cozinha' }).waitFor();
    const cardapio = await novaPagina(navegador, sessao, { publica: true, celular: true });
    await cardapio.goto(`/pedido/${loja.slug}`);
    const produto = cardapio
      .getByRole('article')
      .filter({ has: cardapio.getByRole('heading', { level: 2, name: loja.produto.name }) });
    await produto.waitFor();
    await esperar(1200);

    let sinal;
    const cardapioPronto = new Promise((resolve) => (sinal = resolve));
    const gravacaoCozinha = gravar(cozinha, 'cozinha', async (marca) => {
      await cardapioPronto;
      marca('chegou');
      await esperar(2500);
    });
    clipes.push(
      await gravar(cardapio, 'cardapio', async (marca) => {
        await esperar(600);
        await produto.scrollIntoViewIfNeeded();
        await esperar(500);
        marca('adiciona');
        await produto.getByRole('button', { name: 'Adicionar', exact: true }).click();
        await esperar(800);
        await cardapio.getByRole('button', { name: /Ver carrinho/ }).click();
        await esperar(900);
        await cardapio.getByRole('dialog', { name: 'Carrinho' }).getByRole('button', { name: 'Continuar' }).click();
        marca('dados');
        await cardapio.getByLabel('Nome', { exact: true }).pressSequentially('Paula Exemplo', { delay: 35 });
        await cardapio.getByLabel('WhatsApp', { exact: true }).pressSequentially('11900000018', { delay: 35 });
        await cardapio.getByRole('button', { name: /^Retirada/ }).click();
        await cardapio.getByRole('radio', { name: 'Pix' }).check();
        await esperar(500);
        marca('pede');
        await cardapio.getByRole('button', { name: /^Fazer pedido/ }).click();
        await cardapio.waitForURL(/\/pedido\/status\//);
        marca('confirmado');
        // O aceite que o PDV faria: o pedido entra em preparo e a cozinha recebe sozinha, sem recarregar.
        const pedidos = await api('GET', '/api/storefront/orders', sessao.token);
        const pedido = pedidos.find((item) => item.customerName === 'Paula Exemplo');
        await api('PATCH', `/api/storefront/orders/${pedido.id}`, sessao.token, { status: 'preparing' });
        await esperar(1500);
        sinal();
      })
    );
    clipes.push(await gravacaoCozinha);
    await cozinha.context().close();
    await cardapio.context().close();

    // CRM: Clientes → Quadro por etapa, com a pizza e as barras, e depois as colunas com "Chamar no WhatsApp".
    const crm = await novaPagina(navegador, sessao);
    await crm.goto('/dashboard?tela=clientes');
    await crm.getByRole('tab', { name: 'Quadro por etapa' }).click();
    await crm.locator('.crm-charts').waitFor();
    await crm.evaluate(() => document.querySelector('.crm-charts').scrollIntoView({ block: 'center' }));
    // Mouse fora dos gráficos: a pizza aparece inteira, sem fatia destacada.
    await crm.mouse.move(1590, 880);
    await esperar(600);
    clipes.push(
      await gravar(crm, 'crm', async (marca) => {
        await esperar(2600);
        marca('desce');
        await crm.evaluate(() =>
          document.querySelector('.crm-board').scrollIntoView({ behavior: 'smooth', block: 'center' })
        );
        await esperar(1400);
        marca('quadro');
        await crm.locator('.crm-column.is-at_risk .crm-card').first().hover();
        await esperar(2400);
      })
    );
    await crm.context().close();
  } finally {
    await navegador.close();
  }
  return clipes;
}

(async () => {
  fs.rmSync(CLIPES, { recursive: true, force: true });
  fs.mkdirSync(CLIPES, { recursive: true });
  await preencherPassado();
  await comServidor(0, async () => {
    const sessao = await entrar();
    const catalogo = await api('GET', '/api/storefront', sessao.token);
    await api('PUT', '/api/storefront/settings', sessao.token, { ...catalogo.settings, acceptingOrders: true });
    await preencherHoje(sessao.token, catalogo.products);
    const lista = simples(catalogo.products);
    const produto = lista.find((item) => item.image) ?? lista[0];
    const clipes = await gravarTudo(sessao, { slug: catalogo.settings.slug, produto });
    // Extensão .txt de propósito: é gerado, e o Prettier do projeto não precisa olhar.
    fs.writeFileSync(path.join(CLIPES, 'manifesto.txt'), JSON.stringify(clipes));
  });
  await esperar(300);
  fs.rmSync(pasta, { recursive: true, force: true });
  console.log('Pronto.');
})().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
