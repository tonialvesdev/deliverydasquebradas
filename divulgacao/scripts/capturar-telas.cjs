// Captura as telas reais do sistema com a conta de demonstração. Só lê: não muda o produto nem os dados reais.
// Como usar: ver divulgacao/CLAUDE.md.
const path = require('path');
const fs = require('fs');
const { chromium } = require('@playwright/test');

const BASE = `http://localhost:${process.env.E2E_PORT || '3690'}`;
const SAIDA = path.resolve(process.argv[2] || 'divulgacao/capturas/todas');
const DEMO = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../data/demo-account.json'), 'utf8'));

const slug = (texto) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function entrar(request) {
  for (let tentativa = 0; tentativa < 30; tentativa++) {
    const resposta = await request.post('/api/auth/login', {
      data: { email: DEMO.email, password: DEMO.password }
    });
    if (resposta.ok()) return resposta.json();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Não foi possível entrar com a conta de demonstração.');
}

async function capturarTema(browser, tema, sessao, lojaSlug) {
  const contexto = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 1920, height: 1080 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo'
  });
  await contexto.addInitScript(
    ([valor, temaEscolhido]) => {
      localStorage.setItem('maispedido_session', valor);
      localStorage.setItem('maispedido-theme', temaEscolhido);
    },
    [JSON.stringify({ ...sessao.user, token: sessao.token }), tema]
  );
  const page = await contexto.newPage();
  const registrar = async (nome) => {
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SAIDA, `${tema}-${nome}.png`) });
  };

  await page.goto('/dashboard');
  await page.waitForSelector('.home-card-open');
  await registrar('inicio');
  const modulos = await page.locator('.home-card-open strong').allTextContents();
  for (const modulo of modulos) {
    try {
      await page.goto('/dashboard');
      await page.waitForSelector('.home-card-open');
      await page
        .locator('.home-card-open')
        .filter({ has: page.locator('strong', { hasText: modulo }) })
        .first()
        .click({ timeout: 5000 });
      await registrar(slug(modulo));
    } catch (erro) {
      console.log(`Não capturou "${modulo}": ${erro.message.split('\n')[0]}`);
    }
  }
  await page.goto(`/pedido/${lojaSlug}`);
  await registrar('cardapio-publico');
  await contexto.close();
}

(async () => {
  fs.mkdirSync(SAIDA, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const contexto = await browser.newContext({ baseURL: BASE });
  const sessao = await entrar(contexto.request);
  const catalogo = await (
    await contexto.request.get('/api/storefront', { headers: { 'x-session-token': sessao.token } })
  ).json();
  await contexto.close();
  for (const tema of ['dark', 'light']) await capturarTema(browser, tema, sessao, catalogo.settings.slug);
  await browser.close();
  console.log(`${fs.readdirSync(SAIDA).length} telas salvas em ${SAIDA}`);
})().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
