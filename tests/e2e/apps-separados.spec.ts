import { entrarPelaApi, iniciarSessao } from './ajudas';
import { expect, test } from './fixtures';

/** App do entregador da rede (/entregador) e Central DDQ (/central): pacotes separados do gestor da loja. */
test.describe('apps separados', () => {
  test('app do entregador: boas-vindas, criar conta e acompanhar o cadastro', async ({ page }, info) => {
    test.skip(info.project.name !== 'celular', 'o app do entregador é feito para o celular');
    await page.goto('/entregador');
    await expect(page.getByRole('heading', { level: 1, name: 'Entregue com o Delivery das Quebradas' })).toBeVisible();
    await page.getByRole('link', { name: 'Quero ser entregador' }).click();
    await expect(page).toHaveURL(/\/entregador\/criar-conta$/);

    // CPF e celular únicos por execução (o banco de teste é compartilhado entre os testes).
    const final = String(Date.now()).slice(-7);
    const celular = `219${final.padStart(8, '0')}`;
    const cpf = cpfValido(Number(final));
    await page.getByLabel('Nome completo').fill('Teste Entregador');
    await page.getByLabel('Celular com DDD').fill(celular);
    await page.getByLabel('CPF').fill(cpf);
    await page.getByLabel('Nascimento').fill('1990-01-15');
    await page.getByLabel('Senha (8 ou mais caracteres)').fill('senha-de-teste-1');
    await page.getByRole('button', { name: 'Criar conta' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Olá, Teste' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Termine seu cadastro' })).toBeVisible();
    await page.getByRole('link', { name: 'Continuar cadastro' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Seus dados' })).toBeVisible();
    await page.getByLabel('Cidade').fill('Rio de Janeiro');
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Veículo' })).toBeVisible();
    await page.getByRole('radio', { name: 'Bicicleta' }).click();
    await expect(page.getByText(/Documento com foto \(RG ou CNH\) e Selfie/)).toBeVisible();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Onde e quando' })).toBeVisible();

    // A página do motoboy de loja (/entregador/<código longo>) continua no app principal.
    const motoboy = await page.request.get('/entregador/AbCdEfGhIjKlMnOpQrStUvWx');
    expect(await motoboy.text()).toContain('/assets/main-');
  });

  test('o antigo /admin abre a Central, num pacote separado do gestor', async ({ page, request }) => {
    const sessao = await entrarPelaApi(request);
    await iniciarSessao(page, sessao);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/central$/);
    await expect(page.getByRole('link', { name: /Central DDQ/ })).toBeVisible();
    expect(await page.locator('script[src*="/assets/central-"]').count()).toBe(1);
    // A Central é da equipe da plataforma: não leva ao gestor de uma loja.
    await expect(page.getByRole('button', { name: 'Senha e segurança' })).toBeVisible();
    await expect(page.locator('a[href="/dashboard"]')).toHaveCount(0);
  });
});

/** CPF válido a partir de um número (calcula os dois dígitos verificadores). */
function cpfValido(semente: number) {
  const base = String(100_000_000 + (semente % 800_000_000)).slice(0, 9);
  const digito = (numeros: string) => {
    let soma = 0;
    for (let i = 0; i < numeros.length; i++) soma += Number(numeros[i]) * (numeros.length + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const primeiro = digito(base);
  return `${base}${primeiro}${digito(base + primeiro)}`;
}
