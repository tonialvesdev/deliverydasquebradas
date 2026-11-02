import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
const originalSecret = process.env.SESSION_SECRET;
let pasta: string;
let fechar: (() => void) | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../../database/repository');
  fechar = repositorio.closeDatabases;
  return { ...repositorio, ...(await import('./invoices')) };
}

const configuracao = {
  environment: 'homologacao',
  token: 'token-secreto-da-focus',
  cnpj: '11.222.333/0001-81',
  defaultNcm: '21069090',
  cfop: '5102',
  icmsSituation: '102'
};
const pedido = {
  id: 'o1',
  publicToken: 't',
  businessId: 'b1',
  orderNumber: 7,
  customerName: 'Ana',
  customerPhone: '',
  fulfillment: 'pickup',
  items: [{ productId: 'p1', name: 'X-Burguer', quantity: 1, unitPrice: 30, total: 30 }],
  subtotal: 30,
  deliveryFee: 0,
  total: 30,
  payment: 'pix',
  paymentLabel: 'Pix',
  status: 'finished',
  createdAt: '2026-10-28T12:00:00Z',
  updatedAt: '2026-10-28T12:00:00Z'
};

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-fiscal-'));
  process.env.MAISPEDIDO_DATA_DIR = join(pasta, 'dados');
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
});

afterEach(() => {
  fechar?.();
  fechar = undefined;
  vi.unstubAllGlobals();
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
  if (originalSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSecret;
});

const respostaFocus = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('configuração fiscal', () => {
  it('guarda o token criptografado e o painel só vê o final dele', async () => {
    const { saveFiscalSettings, fiscalSettingsFor, publicFiscalSettings, readCollection } = await carregar();
    const salvo = await saveFiscalSettings('b1', configuracao);
    expect('value' in salvo).toBe(true);
    const bruto = JSON.stringify(await readCollection('fiscal-settings'));
    expect(bruto).not.toContain('token-secreto-da-focus');
    expect(bruto).toContain('tokenEncrypted');
    const lido = await fiscalSettingsFor('b1');
    expect(lido.token).toBe('token-secreto-da-focus');
    expect(publicFiscalSettings(lido)).toMatchObject({ tokenHint: '••••ocus', configured: true });
    expect(publicFiscalSettings(lido)).not.toHaveProperty('token');
  });

  it('token vazio ao salvar mantém o atual', async () => {
    const { saveFiscalSettings, fiscalSettingsFor } = await carregar();
    await saveFiscalSettings('b1', configuracao);
    await saveFiscalSettings('b1', { ...configuracao, token: '', cfop: '5405' });
    expect(await fiscalSettingsFor('b1')).toMatchObject({ token: 'token-secreto-da-focus', cfop: '5405' });
  });

  it('recusa NCM, CFOP e produção sem dados', async () => {
    const { saveFiscalSettings } = await carregar();
    expect(await saveFiscalSettings('b1', { ...configuracao, defaultNcm: '123' })).toEqual({
      error: expect.stringContaining('8 dígitos')
    });
    expect(await saveFiscalSettings('b1', { ...configuracao, cfop: '6102' })).toEqual({
      error: expect.stringContaining('começa com 5')
    });
    expect(await saveFiscalSettings('b2', { ...configuracao, token: '', environment: 'producao' })).toEqual({
      error: expect.stringContaining('produção')
    });
  });
});

describe('emissão da NFC-e', () => {
  it('autoriza e não deixa emitir de novo para o mesmo pedido', async () => {
    const { saveFiscalSettings, issueInvoiceForOrder, writeCollection } = await carregar();
    await saveFiscalSettings('b1', configuracao);
    await writeCollection('storefront-orders', [pedido]);
    const fetchMock = respostaFocus(201, {
      status: 'autorizado',
      numero: '15',
      serie: '1',
      chave_nfe: 'NFe35261011222333000181650010000000151000000150',
      caminho_danfe: '/arquivos/danfe.html'
    });
    vi.stubGlobal('fetch', fetchMock);
    const primeira = await issueInvoiceForOrder('b1', 'o1');
    expect(primeira).toMatchObject({ invoice: { status: 'authorized', number: '15', total: 30, orderNumber: 7 } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/homologacao\.focusnfe\.com\.br\/v2\/nfce\?ref=mp7-/);
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('token-secreto-da-focus:').toString('base64')}`
    );
    expect(await issueInvoiceForOrder('b1', 'o1')).toMatchObject({ status: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('resposta perdida fica "em processamento" (não emite de novo) até a consulta resolver', async () => {
    const { saveFiscalSettings, issueInvoiceForOrder, refreshInvoice, writeCollection } = await carregar();
    await saveFiscalSettings('b1', configuracao);
    await writeCollection('storefront-orders', [pedido]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    const emitida = await issueInvoiceForOrder('b1', 'o1');
    expect(emitida).toMatchObject({ invoice: { status: 'processing' } });
    expect(await issueInvoiceForOrder('b1', 'o1')).toMatchObject({ status: 409 });
    // A consulta mostra que a nota nunca chegou à Focus: libera emitir de novo.
    vi.stubGlobal('fetch', respostaFocus(404, { codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' }));
    const consultada = await refreshInvoice('b1', (emitida as { invoice: { id: string } }).invoice.id);
    expect(consultada?.status).toBe('error');
    vi.stubGlobal('fetch', respostaFocus(201, { status: 'autorizado', numero: '16' }));
    expect(await issueInvoiceForOrder('b1', 'o1')).toMatchObject({ invoice: { status: 'authorized', number: '16' } });
  });

  it('rejeição da SEFAZ fica registrada com o motivo e permite emitir de novo', async () => {
    const { saveFiscalSettings, issueInvoiceForOrder, writeCollection } = await carregar();
    await saveFiscalSettings('b1', configuracao);
    await writeCollection('storefront-orders', [pedido]);
    vi.stubGlobal(
      'fetch',
      respostaFocus(200, { status: 'erro_autorizacao', mensagem_sefaz: 'Rejeição 778: NCM inexistente' })
    );
    expect(await issueInvoiceForOrder('b1', 'o1')).toMatchObject({
      invoice: { status: 'rejected', message: 'Rejeição 778: NCM inexistente' }
    });
    vi.stubGlobal('fetch', respostaFocus(201, { status: 'autorizado', numero: '17' }));
    expect(await issueInvoiceForOrder('b1', 'o1')).toMatchObject({ invoice: { status: 'authorized' } });
  });

  it('não emite sem configuração, para pedido cancelado ou de outra loja', async () => {
    const { saveFiscalSettings, issueInvoiceForOrder, writeCollection } = await carregar();
    await writeCollection('storefront-orders', [
      pedido,
      { ...pedido, id: 'o2', status: 'cancelled' },
      { ...pedido, id: 'o3', businessId: 'outra' }
    ]);
    expect(await issueInvoiceForOrder('b1', 'o1')).toMatchObject({ error: expect.stringContaining('Configure') });
    await saveFiscalSettings('b1', configuracao);
    expect(await issueInvoiceForOrder('b1', 'o2')).toMatchObject({ error: expect.stringContaining('cancelado') });
    expect(await issueInvoiceForOrder('b1', 'o3')).toMatchObject({ status: 404 });
  });
});
