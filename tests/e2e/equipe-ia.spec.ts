import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

test.describe('Equipe de IA', () => {
  test('Lia mostra a IA dela, o estúdio de imagem e avisa quando a chave não está configurada', async ({
    page,
    request,
    errosDoNavegador
  }, info) => {
    test.skip(info.project.name === 'celular', 'No celular a barra lateral vira gaveta; o fluxo é o mesmo.');
    // Sem chaves no servidor de teste: a resposta 503 é esperada e aparece como aviso no chat.
    errosDoNavegador.ignorar(/status of 503/);
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Equipe de IA' }).first().click();
    await page.getByRole('button', { name: /Lia/ }).first().click();

    await expect(page.getByRole('heading', { level: 1, name: /Lia/ })).toBeVisible();
    await expect(page.getByText('Claude (Anthropic) não configurado')).toBeVisible();
    const estudio = page.getByRole('region', { name: 'Gerar imagem' });
    await expect(estudio).toBeVisible();
    // Imagens só pelo ChatGPT: sem a escolha de motor.
    await expect(estudio.getByText('Foto realista (FLUX)')).toHaveCount(0);
    await expect(estudio.getByText(/falta a chave da OpenAI/)).toBeVisible();
    if (process.env.E2E_CAPTURAS)
      await page.screenshot({ path: `${process.env.E2E_CAPTURAS}/lia.png`, fullPage: true });

    // Mensagem enviada: como o agente está "em preparação" sem chave, o aviso de pendência aparece na conversa.
    await page.getByPlaceholder('Converse com Lia…').fill('Crie um conceito para a pizza calabresa');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByText('A Lia está pronta para desenvolver criativos')).toBeVisible();
  });
});
