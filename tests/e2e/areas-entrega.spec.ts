import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

test.describe('áreas de entrega', () => {
  test('com endereço cadastrado, a tela abre com a loja e as áreas no mapa, sem pedir o endereço de novo', async ({
    page,
    request
  }) => {
    const sessao = await entrarPelaApi(request);
    // Endereço e área já salvos no servidor (este navegador nunca abriu a tela: não tem cópia local).
    await request.put('/api/storefront/delivery', {
      headers: { 'x-session-token': sessao.token },
      data: {
        address: {
          cep: '22780580',
          street: 'Rua Reverência',
          number: '400',
          complement: 'loja 17',
          neighborhood: 'Curicica',
          city: 'Rio de Janeiro',
          state: 'RJ',
          center: [-22.957, -43.383],
          geocodingPrecision: 'street'
        },
        zones: [
          {
            id: 'z1',
            name: 'Curicica',
            active: true,
            fee: 6,
            radiusKm: 0,
            minimumOrder: 0,
            center: [-22.957, -43.383],
            color: '#8fb800',
            points: [
              [-22.95, -43.39],
              [-22.95, -43.375],
              [-22.965, -43.375],
              [-22.965, -43.39]
            ]
          }
        ]
      }
    });
    await iniciarSessao(page, sessao);
    await page.goto('/dashboard?tela=areas-de-entrega');

    await expect(page.getByText('Rua Reverência, 400 · loja 17 · Rio de Janeiro/RJ')).toBeVisible();
    await expect(page.locator('.delivery-map .leaflet-marker-icon').first()).toBeVisible();
    // O cartão do endereço fica fechado: nada de "Informe o CEP" nem de "Atualizar endereço" à toa.
    await expect(page.locator('details.store-address-card')).toHaveJSProperty('open', false);
    await expect(page.getByText('Informe o CEP para localizar a loja.')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Atualizar endereço da loja' })).toBeHidden();

    // Abrindo o cartão, o endereço salvo já está preenchido.
    await page.getByText('Endereço da loja', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Atualizar endereço da loja' })).toBeVisible();
    await expect(page.getByText(/O ponto da loja foi achado pela rua/)).toBeVisible();
  });
});
