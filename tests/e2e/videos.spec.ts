import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

/** Confere o arquivo de verdade, quando o FFmpeg está no computador. */
function conferirVideo(caminho: string) {
  try {
    return execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'csv=p=0', caminho],
      { encoding: 'utf8' }
    ).trim();
  } catch {
    return null;
  }
}

test.describe('Vídeos gerados no navegador', () => {
  test('a Lia grava o vídeo de um produto real do cardápio', async ({ page, request }, info) => {
    test.skip(info.project.name === 'celular', 'No celular a barra lateral vira gaveta; o fluxo é o mesmo.');
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    // A conta de demonstração não tem fotos: o primeiro produto recebe uma imagem, como viria do cardápio.
    const foto = `data:image/png;base64,${readFileSync('public/og-default.png').toString('base64')}`;
    await page.route('**/api/storefront', async (rota) => {
      const resposta = await rota.fetch();
      const corpo = (await resposta.json()) as { products: { image?: string }[] };
      corpo.products[0].image = foto;
      await rota.fulfill({ response: resposta, json: corpo });
    });
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Equipe de IA' }).first().click();
    await page.getByRole('button', { name: /Lia/ }).first().click();

    const estudio = page.getByRole('region', { name: 'Criar vídeo' });
    await expect(estudio).toBeVisible();
    const produto = estudio.getByLabel('Produto');
    await expect(produto).toBeVisible();
    await expect(estudio.getByRole('img', { name: /Prévia do vídeo/ })).toBeVisible();

    const baixando = page.waitForEvent('download', { timeout: 30_000 });
    await estudio.getByRole('button', { name: 'Baixar vídeo' }).click();
    await expect(estudio.getByRole('button', { name: /Gravando/ })).toBeVisible();
    const arquivo = await baixando;
    expect(arquivo.suggestedFilename()).toMatch(/^reel-.+\.(mp4|webm)$/);

    const caminho = info.outputPath(arquivo.suggestedFilename());
    await arquivo.saveAs(caminho);
    const dados = conferirVideo(caminho);
    if (dados) expect(dados).toMatch(/,?1080,1920/);
    await expect(estudio.getByRole('status')).toContainText('baixado');
    if (process.env.E2E_CAPTURAS) await estudio.screenshot({ path: `${process.env.E2E_CAPTURAS}/tela-lia.png` });
    if (process.env.E2E_CAPTURAS) await arquivo.saveAs(`${process.env.E2E_CAPTURAS}/${arquivo.suggestedFilename()}`);
  });

  test('o marco de pedidos aparece na tela inicial, e fechar não mostra de novo', async ({ page, request }, info) => {
    test.skip(info.project.name === 'celular', 'O fluxo é o mesmo no celular.');
    const sessao = await entrarPelaApi(request);
    // A conta de demonstração não chegou a um marco. A contagem real é testada em createOrder.test.ts.
    const milestone = 1000;
    await page.route('**/api/storefront/milestone', (rota) => rota.fulfill({ json: { orders: 1042, milestone } }));
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    const inicio = page.getByRole('button', { name: /Início/ }).first();
    if (await inicio.isVisible().catch(() => false)) await inicio.click();

    const cartao = page.getByRole('region', { name: 'Marco de pedidos' });
    await expect(cartao).toBeVisible();
    if (process.env.E2E_CAPTURAS) await page.screenshot({ path: `${process.env.E2E_CAPTURAS}/tela-inicio.png` });

    const baixando = page.waitForEvent('download', { timeout: 30_000 });
    await cartao.getByRole('button', { name: 'Baixar vídeo para postar' }).click();
    const arquivo = await baixando;
    expect(arquivo.suggestedFilename()).toContain(`marco-${milestone}-pedidos`);
    if (process.env.E2E_CAPTURAS) await arquivo.saveAs(`${process.env.E2E_CAPTURAS}/${arquivo.suggestedFilename()}`);

    await cartao.getByRole('button', { name: 'Fechar' }).click();
    await expect(cartao).toBeHidden();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Marco de pedidos' })).toBeHidden();
  });
});
