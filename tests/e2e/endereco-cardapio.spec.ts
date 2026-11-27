import { entrarPelaApi } from './ajudas';
import { expect, test } from './fixtures';

// O endereço do cardápio acompanha o nome da loja; o endereço antigo continua abrindo o cardápio.
test.describe('endereço do cardápio', () => {
  test('ao trocar o nome da loja, o link muda e o antigo leva ao novo', async ({ page, request }, info) => {
    test.skip(info.project.name !== 'desktop', 'mesma regra no celular');
    const sessao = await entrarPelaApi(request);
    const cabecalho = { 'x-session-token': sessao.token };
    const lerEndereco = async () =>
      (await (await request.get('/api/storefront', { headers: cabecalho })).json()).settings;
    const antes = await lerEndereco();
    const negocio = String(sessao.user.businessId);
    const nomeOriginal = (await (await request.get(`/api/storefront/public/${antes.slug}`)).json()).business
      ?.name as string;

    try {
      const trocado = await request.put(`/api/businesses/${negocio}`, {
        headers: cabecalho,
        data: { name: 'Toni Burguers' }
      });
      expect(trocado.ok()).toBeTruthy();
      const depois = await lerEndereco();
      expect(depois.slug).toMatch(/^toni-burguers-/);
      expect(depois.slug).not.toBe(antes.slug);

      // Uma tela aberta antes da troca manda o endereço antigo de volta: o novo continua.
      const salvo = await request.put('/api/storefront/settings', {
        headers: cabecalho,
        data: { ...depois, slug: antes.slug }
      });
      expect(salvo.ok()).toBeTruthy();
      expect((await lerEndereco()).slug).toBe(depois.slug);

      // Link antigo (QR Code impresso, mensagem já enviada): abre o cardápio e passa para o endereço novo.
      await page.goto(`/pedido/${antes.slug}?mesa=3`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${depois.slug}\\?mesa=3$`));
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    } finally {
      if (nomeOriginal)
        await request.put(`/api/businesses/${negocio}`, { headers: cabecalho, data: { name: nomeOriginal } });
    }
  });

  test('endereço escolhido à mão não muda com o nome da loja', async ({ request }, info) => {
    test.skip(info.project.name !== 'desktop', 'mesma regra no celular');
    const sessao = await entrarPelaApi(request);
    const cabecalho = { 'x-session-token': sessao.token };
    const negocio = String(sessao.user.businessId);
    const ajustes = async () => (await (await request.get('/api/storefront', { headers: cabecalho })).json()).settings;
    const antes = await ajustes();
    const nomeOriginal = (await (await request.get(`/api/storefront/public/${antes.slug}`)).json()).business
      ?.name as string;
    try {
      expect(
        (
          await request.put('/api/storefront/settings', {
            headers: cabecalho,
            data: { ...antes, slug: 'minha-loja-e2e' }
          })
        ).ok()
      ).toBeTruthy();
      await request.put(`/api/businesses/${negocio}`, { headers: cabecalho, data: { name: 'Outro Nome Qualquer' } });
      expect((await ajustes()).slug).toBe('minha-loja-e2e');
    } finally {
      await request.put('/api/storefront/settings', {
        headers: cabecalho,
        data: { ...(await ajustes()), slug: antes.slug }
      });
      if (nomeOriginal)
        await request.put(`/api/businesses/${negocio}`, { headers: cabecalho, data: { name: nomeOriginal } });
    }
    // Voltar ao endereço anterior (escolha à mão) funciona.
    expect((await ajustes()).slug).toBe(antes.slug);
  });
});
