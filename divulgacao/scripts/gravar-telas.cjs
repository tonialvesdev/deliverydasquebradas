// Grava as telas reais do sistema para o vídeo, num servidor temporário com uma pasta de dados vazia.
// Preenche a conta de demonstração com pedidos de exemplo pela API real. Nunca toca nos dados reais.
// Como usar: ver divulgacao/CLAUDE.md.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { chromium } = require('@playwright/test');

const RAIZ = path.resolve(__dirname, '../..');
const CLIPES = path.join(RAIZ, 'divulgacao/video/clipes');
const PORTA = process.env.E2E_PORT || '3691';
const BASE = `http://localhost:${PORTA}`;
const DEMO = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/demo-account.json'), 'utf8'));
const LARGURA = 1600;
const ALTURA = 900;
const ESCALA = 1.5;

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-video-'));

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
  return resposta.json();
}

const entrar = () => api('POST', '/api/auth/login', null, { email: DEMO.email, password: DEMO.password });

/** Nomes e telefones claramente de exemplo. */
const CLIENTES = {
  Ana: { nome: 'Ana Exemplo', telefone: '11900000001', dias: [20, 10, 3] },
  Bruno: { nome: 'Bruno Exemplo', telefone: '11900000002', dias: [45, 35] },
  Carla: { nome: 'Carla Exemplo', telefone: '11900000003', dias: [90, 2] },
  Diego: { nome: 'Diego Exemplo', telefone: '11900000004', dias: [70] },
  Elisa: { nome: 'Elisa Exemplo', telefone: '11900000005', dias: [1] },
  Felipe: { nome: 'Felipe Exemplo', telefone: '11900000006', dias: [25, 5] },
  Gabi: { nome: 'Gabi Exemplo', telefone: '11900000007', dias: [40] }
};

function corpoPedido(cliente, produtos, indice, extra = {}) {
  const lista = produtos.filter((produto) => produto.available && !produto.soldOut && !produto.optionGroups?.length);
  const produto = lista[indice % lista.length];
  return {
    customerName: cliente.nome,
    customerPhone: cliente.telefone,
    fulfillment: 'pickup',
    paymentLabel: 'Dinheiro',
    items: [{ productId: produto.id, name: produto.name, quantity: 1 + (indice % 2), unitPrice: produto.price }],
    ...extra
  };
}

async function preencherPassado() {
  const dias = [...new Set(Object.values(CLIENTES).flatMap((cliente) => cliente.dias))].sort((a, b) => b - a);
  for (const dia of dias) {
    await comServidor(dia, async () => {
      const { token } = await entrar();
      const { products } = await api('GET', '/api/storefront', token);
      let indice = dia;
      for (const cliente of Object.values(CLIENTES).filter((item) => item.dias.includes(dia))) {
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
  await pedir({ nome: 'Julia Exemplo', telefone: '11900000013' }, 0, 'delivery', {
    fulfillment: 'delivery',
    addressText: 'Rua de Exemplo, 100'
  });
  await pedir({ nome: 'Marcos Exemplo', telefone: '11900000014' }, 3, 'preparing');
  await pedir({ nome: 'Rafa Exemplo', telefone: '11900000015' }, 1, 'preparing', {
    fulfillment: 'table',
    tableNumber: 4
  });
  await pedir({ nome: 'Nina Exemplo', telefone: '11900000016' }, 2);
  await pedir({ nome: 'Otavio Exemplo', telefone: '11900000017' }, 0, null, {
    fulfillment: 'delivery',
    addressText: 'Avenida de Exemplo, 200'
  });
}

/** Grava a tela enquanto a tarefa roda, em 2400 px, para o texto continuar nítido quando a câmera aproxima. */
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
  await tarefa();
  ativo = false;
  await captura;
  const duracao = quadros.length ? quadros[quadros.length - 1].t : 0;
  console.log(
    `${nome}: ${quadros.length} quadros, ${duracao.toFixed(1)} s, ${(quadros.length / duracao).toFixed(0)} por segundo`
  );
  return { nome, quadros };
}

async function novaPagina(navegador, sessao, publica = false) {
  const contexto = await navegador.newContext({
    baseURL: BASE,
    viewport: { width: LARGURA, height: ALTURA },
    deviceScaleFactor: ESCALA,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo'
  });
  await contexto.addInitScript(
    ([valor, chave, publicaAqui]) => {
      localStorage.setItem('maispedido-theme', 'dark');
      if (publicaAqui) return;
      localStorage.setItem('maispedido_session', valor);
      localStorage.setItem(chave, 'false');
    },
    [
      JSON.stringify({ ...sessao.user, token: sessao.token }),
      `maispedido_pdv_${String(sessao.user.businessId)}_auto_accept`,
      publica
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
    // PDV: um pedido anda pelo quadro.
    const pdv = await novaPagina(navegador, sessao);
    await pdv.goto('/dashboard');
    await abrirModulo(pdv, 'Pedidos (PDV)');
    await cartao(pdv, 'Nina Exemplo').waitFor();
    await esperar(800);
    clipes.push(
      await gravar(pdv, 'pdv', async () => {
        await esperar(1500);
        await cartao(pdv, 'Nina Exemplo')
          .getByRole('button', { name: /Aceitar pedido/ })
          .click();
        await esperar(1800);
        await cartao(pdv, 'Marcos Exemplo')
          .locator('button')
          .filter({ hasText: /Pedido pronto|Pronto|Finalizar|Retirado|Saiu/i })
          .first()
          .click();
        await esperar(1800);
        await cartao(pdv, 'Julia Exemplo')
          .locator('button')
          .filter({ hasText: /Finalizar|Entregue|Concluir/i })
          .first()
          .click();
        await esperar(2200);
      })
    );
    await pdv.screenshot({ path: path.join(CLIPES, 'pdv-fim.png') });
    await pdv.context().close();

    // Cardápio e cozinha ao mesmo tempo: o mesmo pedido, nas duas telas.
    const cozinha = await novaPagina(navegador, sessao);
    await cozinha.goto('/dashboard');
    await abrirModulo(cozinha, 'Cozinha · KDS');
    await cozinha.getByRole('heading', { name: 'Cozinha' }).waitFor();
    const cardapio = await novaPagina(navegador, sessao, true);
    await cardapio.goto(`/pedido/${loja.slug}`);
    await cardapio.getByRole('heading', { level: 2, name: loja.produto.name }).waitFor();
    await esperar(800);

    let sinal;
    const cardapioPronto = new Promise((resolve) => (sinal = resolve));
    const gravacaoCozinha = gravar(cozinha, 'cozinha', async () => {
      await cardapioPronto;
      await esperar(1800);
    });
    clipes.push(
      await gravar(cardapio, 'cardapio', async () => {
        await esperar(700);
        await cardapio
          .getByRole('article')
          .filter({ has: cardapio.getByRole('heading', { level: 2, name: loja.produto.name }) })
          .getByRole('button', { name: 'Adicionar', exact: true })
          .click();
        await esperar(700);
        await cardapio.getByRole('button', { name: /Ver carrinho/ }).click();
        await esperar(900);
        await cardapio.getByRole('dialog', { name: 'Carrinho' }).getByRole('button', { name: 'Continuar' }).click();
        await cardapio.getByLabel('Nome', { exact: true }).fill('Paula Exemplo');
        await cardapio.getByLabel('WhatsApp', { exact: true }).fill('(11) 90000-0018');
        await cardapio.getByRole('button', { name: /^Retirada/ }).click();
        await cardapio.getByRole('radio', { name: 'Dinheiro' }).check();
        await esperar(500);
        await cardapio.getByRole('button', { name: /^Fazer pedido/ }).click();
        await cardapio.waitForURL(/\/pedido\/status\//);
        // O aceite que o PDV faria: o pedido entra em preparo e a cozinha recebe sozinha, sem recarregar.
        const pedidos = await api('GET', '/api/storefront/orders', sessao.token);
        const pedido = pedidos.find((item) => item.customerName === 'Paula Exemplo');
        await api('PATCH', `/api/storefront/orders/${pedido.id}`, sessao.token, { status: 'preparing' });
        await esperar(1500);
        sinal();
      })
    );
    clipes.push(await gravacaoCozinha);
    await cozinha.screenshot({ path: path.join(CLIPES, 'cozinha-fim.png') });
    await cozinha.context().close();
    await cardapio.context().close();

    // CRM: as etapas são calculadas a partir dos pedidos.
    const crm = await novaPagina(navegador, sessao);
    await crm.goto('/dashboard');
    await abrirModulo(crm, 'Clientes');
    await crm.getByRole('heading', { name: 'Clientes' }).waitFor();
    await esperar(1000);
    clipes.push(
      await gravar(crm, 'crm', async () => {
        await esperar(1300);
        await crm
          .getByRole('button', { name: /^Recorrente/ })
          .first()
          .click();
        await esperar(1500);
        await crm
          .getByRole('button', { name: /^Em risco/ })
          .first()
          .click();
        await esperar(1500);
        await crm.getByText('Bruno Exemplo').first().click();
        await esperar(2500);
      })
    );
    await crm.context().close();

    // Diagnóstico: o placar anima quando a tela abre.
    const diagnostico = await novaPagina(navegador, sessao);
    await diagnostico.goto('/dashboard');
    await diagnostico.locator('.home-card-open').first().waitFor();
    await esperar(500);
    clipes.push(
      await gravar(diagnostico, 'diagnostico', async () => {
        await esperar(300);
        await abrirModulo(diagnostico, 'Diagnóstico');
        await esperar(5000);
      })
    );
    await diagnostico.context().close();

    // Leo: a conversa real, parada. Sem chave de IA não há resposta, e o vídeo não simula uma.
    const leo = await novaPagina(navegador, sessao);
    await leo.goto('/dashboard');
    await leo.getByRole('button', { name: 'Equipe de IA' }).first().click();
    await leo.getByRole('button', { name: /Leo/ }).first().click();
    await esperar(1000);
    clipes.push(
      await gravar(leo, 'leo', async () => {
        await esperar(800);
      })
    );
    await leo.context().close();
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
    const produto = catalogo.products.find((item) => item.available && !item.soldOut && !item.optionGroups?.length);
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
