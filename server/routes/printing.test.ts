import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, MenuProduct, PrintJob, StorefrontOrder, StorefrontSettings, User } from '../../src/types';
import { printQueueAlerts, runPrintRound } from '../../src/services/printStation';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;
let esperarEfeitos: (() => Promise<unknown>) | undefined;

const loja = { id: 'b', userId: 'dono', name: 'Pizzaria', city: 'Rio', state: 'RJ' } as Business;
const dono = { id: 'dono', name: 'Dona', email: 'd@x.com', businessId: 'b', password: 'x' } as User;
const ajustes = (extra: Partial<StorefrontSettings> = {}) =>
  ({
    id: 'b',
    businessId: 'b',
    slug: 'loja-b',
    enabled: true,
    acceptingOrders: true,
    autoAcceptOrders: true,
    deliveryEnabled: true,
    pickupEnabled: true,
    defaultDeliveryFee: 6,
    minimumOrder: 0,
    estimatedDeliveryMinutes: 50,
    estimatedPickupMinutes: 25,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra
  }) as StorefrontSettings;
const pedidoDoCliente = {
  customerName: 'Ana',
  customerPhone: '5521988887777',
  fulfillment: 'pickup',
  payment: 'cash',
  items: [{ productId: 'pizza', quantity: 1 }]
};

async function iniciar({ impressao = true, ajustesDaLoja = {} as Partial<StorefrontSettings> } = {}) {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [ajustes(ajustesDaLoja)]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [
    {
      id: 'pizza',
      businessId: 'b',
      name: 'Pizza',
      description: '',
      category: 'Pizzas',
      price: 40,
      available: true
    } as MenuProduct
  ]);
  const rotas = await import('./storefront');
  const fila = await import('../services/printQueue');
  esperarEfeitos = (await import('../services/orderEffects')).settleOrderEffects;
  await fila.savePrintSettings('b', { enabled: impressao, sources: ['whatsapp', 'site', 'ifood'] });
  const criar = async (opcoes: Parameters<typeof rotas.createStorefrontOrder>[2] = {}) => {
    const criado = await rotas.createStorefrontOrder(
      (await rotas.resolvePublicStore('loja-b'))!,
      pedidoDoCliente,
      opcoes
    );
    if ('error' in criado) throw new Error(criado.error);
    return criado.order;
  };
  const trabalhos = () => repositorio.readCollection<PrintJob>('print-jobs');
  const pedidos = () => repositorio.readCollection<StorefrontOrder>('storefront-orders');
  return { repositorio, rotas, fila, criar, trabalhos, pedidos };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-impressao-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await esperarEfeitos?.();
  esperarEfeitos = undefined;
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('quando a comanda entra na fila', () => {
  it('pedido que entra em preparo gera uma comanda', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    expect(await c.trabalhos()).toMatchObject([{ orderId: pedido.id, status: 'pending', reprint: false }]);
  });

  it('loja nova: a impressão automática já vem ligada, para o cardápio digital e o PDV', async () => {
    const { DEFAULT_PRINT_SETTINGS } = await import('../services/printQueue');
    expect(DEFAULT_PRINT_SETTINGS.enabled).toBe(true);
    expect(DEFAULT_PRINT_SETTINGS.sources).toEqual(expect.arrayContaining(['site', 'pdv']));
  });

  it('com a impressão automática desligada pela loja, nada entra na fila', async () => {
    const c = await iniciar({ impressao: false });
    await c.criar();
    expect(await c.trabalhos()).toHaveLength(0);
  });

  it('sem aceite automático, imprime quando a equipe aceita, não antes', async () => {
    const c = await iniciar({ ajustesDaLoja: { autoAcceptOrders: false } });
    const pedido = await c.criar();
    expect(await c.trabalhos()).toHaveLength(0);
    await c.rotas.changeOrderStatus(loja, pedido.id, 'preparing');
    expect(await c.trabalhos()).toHaveLength(1);
  });

  it('comanda por setor: uma via para cada setor com itens e a completa; o setor imprime só os itens dele', async () => {
    const c = await iniciar();
    await c.fila.savePrintSettings('b', {
      enabled: true,
      sources: ['whatsapp', 'site', 'ifood'],
      mode: 'sectors',
      sectors: [
        { name: 'Cozinha', categories: ['Pizzas'] },
        { name: 'Bar', categories: ['Bebidas'] }
      ]
    });
    const pedido = await c.criar();
    const vias = await c.trabalhos();
    // Só pizza no pedido: a cozinha e a completa (o bar não recebe nada).
    expect(vias.map((via) => via.sectorName ?? 'completa').sort()).toEqual(['Cozinha', 'completa']);
    const primeira = await c.fila.claimNextPrint('b', 'pc-1');
    expect(primeira?.order.id).toBe(pedido.id);
    // Voltar para o preparo não cria outra leva de vias.
    await c.fila.enqueueOrderPrint({ ...pedido, status: 'preparing' });
    expect(await c.trabalhos()).toHaveLength(2);
  });

  it('modo normal continua com uma comanda só', async () => {
    const c = await iniciar();
    await c.fila.savePrintSettings('b', {
      enabled: true,
      sources: ['site'],
      mode: 'single',
      sectors: [{ name: 'Cozinha', categories: ['Pizzas'] }]
    });
    await c.criar();
    expect((await c.trabalhos()).map((via) => via.sectorId)).toEqual([undefined]);
  });

  it('origem desmarcada não imprime', async () => {
    const c = await iniciar();
    await c.fila.savePrintSettings('b', { enabled: true, sources: ['ifood'] });
    await c.criar({ source: 'whatsapp' });
    expect(await c.trabalhos()).toHaveLength(0);
  });

  it('voltar e entrar em preparo de novo, ou repetir as etapas do pedido, não cria outra comanda', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    await c.rotas.changeOrderStatus(loja, pedido.id, 'waiting');
    await c.rotas.changeOrderStatus(loja, pedido.id, 'preparing');
    await c.fila.enqueueOrderPrint({ ...pedido, status: 'preparing' });
    expect(await c.trabalhos()).toHaveLength(1);
  });

  it('as outras etapas não imprimem', async () => {
    const c = await iniciar({ ajustesDaLoja: { autoAcceptOrders: false } });
    const pedido = await c.criar();
    await c.rotas.changeOrderStatus(loja, pedido.id, 'delivery');
    await c.rotas.changeOrderStatus(loja, pedido.id, 'finished');
    expect(await c.trabalhos()).toHaveLength(0);
  });
});

describe('o computador de impressão', () => {
  it('dois computadores ao mesmo tempo: só um recebe a comanda', async () => {
    const c = await iniciar();
    await c.criar();
    const [primeiro, segundo] = await Promise.all([
      c.fila.claimNextPrint('b', 'computador-1'),
      c.fila.claimNextPrint('b', 'computador-2')
    ]);
    expect([primeiro, segundo].filter(Boolean)).toHaveLength(1);
  });

  it('impressa: fica como enviada, e o pedido registra que já saiu', async () => {
    const c = await iniciar();
    await c.criar();
    const pego = await c.fila.claimNextPrint('b', 'computador-1');
    await c.fila.reportPrintResult('b', pego!.job.id, 'computador-1', null);
    expect((await c.trabalhos())[0]).toMatchObject({ status: 'sent' });
    expect((await c.pedidos())[0].printedAt).toBeTruthy();
    expect(await c.fila.claimNextPrint('b', 'computador-1')).toBeNull();
  });

  it('erro na impressora: tenta de novo mais tarde e, esgotadas as tentativas, fica com erro e o pedido segue', async () => {
    const c = await iniciar();
    await c.criar();
    let agora = Date.now();
    for (let tentativa = 1; tentativa <= c.fila.MAX_ATTEMPTS; tentativa++) {
      const pego = await c.fila.claimNextPrint('b', 'computador-1', agora);
      expect(pego).not.toBeNull();
      await c.fila.reportPrintResult('b', pego!.job.id, 'computador-1', 'Sem papel', agora);
      if (tentativa < c.fila.MAX_ATTEMPTS) expect(await c.fila.claimNextPrint('b', 'computador-1', agora)).toBeNull();
      agora += 10 * 60_000;
    }
    expect((await c.trabalhos())[0]).toMatchObject({ status: 'failed', error: 'Sem papel' });
    expect(await c.fila.claimNextPrint('b', 'computador-1', agora)).toBeNull();
    const pedidos = await c.pedidos();
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].status).toBe('preparing');
    expect(pedidos[0].printedAt).toBeUndefined();
  });

  it('computador sumiu com a comanda: outro assume, marcada como possível reimpressão', async () => {
    const c = await iniciar();
    await c.criar();
    const agora = Date.now();
    await c.fila.claimNextPrint('b', 'computador-1', agora);
    expect(await c.fila.claimNextPrint('b', 'computador-2', agora + 1_000)).toBeNull();
    const assumido = await c.fila.claimNextPrint('b', 'computador-2', agora + c.fila.CLAIM_MS);
    expect(assumido?.job).toMatchObject({ claimedBy: 'computador-2', reprint: true });
    // A resposta atrasada de quem perdeu a reserva não muda nada.
    expect(await c.fila.reportPrintResult('b', assumido!.job.id, 'computador-1', null)).toBeNull();
    expect((await c.trabalhos())[0].status).toBe('printing');
  });

  it('pedido cancelado antes de imprimir não vai para a cozinha', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    await c.rotas.changeOrderStatus(loja, pedido.id, 'cancelled');
    expect(await c.fila.claimNextPrint('b', 'computador-1')).toBeNull();
    expect((await c.trabalhos())[0].status).toBe('skipped');
  });

  it('impresso à mão enquanto esperava: a automática não repete', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    await c.fila.markOrderPrinted('b', pedido.id);
    expect(await c.fila.claimNextPrint('b', 'computador-1')).toBeNull();
  });

  it('"Imprimir de novo" depois de enviada sai como reimpressão', async () => {
    const c = await iniciar();
    await c.criar();
    const pego = await c.fila.claimNextPrint('b', 'computador-1');
    await c.fila.reportPrintResult('b', pego!.job.id, 'computador-1', null);
    await c.fila.retryPrint('b', pego!.job.id);
    expect((await c.fila.claimNextPrint('b', 'computador-1'))?.job).toMatchObject({ reprint: true });
  });

  it('"Cancelar reimpressão" na fila: não sai, e a comanda volta a constar como impressa', async () => {
    const c = await iniciar();
    await c.criar();
    const pego = await c.fila.claimNextPrint('b', 'computador-1');
    await c.fila.reportPrintResult('b', pego!.job.id, 'computador-1', null);
    await c.fila.retryPrint('b', pego!.job.id);
    const cancelada = await c.fila.cancelPrint('b', pego!.job.id);
    expect(cancelada).toMatchObject({ status: 'sent', cancelledAt: expect.any(String) });
    expect(await c.fila.claimNextPrint('b', 'computador-1')).toBeNull();
    // Reimprimir de novo depois de cancelar continua possível.
    await c.fila.retryPrint('b', pego!.job.id);
    const denovo = (await c.trabalhos())[0];
    expect(denovo.status).toBe('pending');
    expect(denovo.cancelledAt).toBeUndefined();
  });

  it('cancelar uma comanda que nunca saiu: fica como não impressa', async () => {
    const c = await iniciar();
    await c.criar();
    expect(await c.fila.cancelPrint('b', (await c.trabalhos())[0].id)).toMatchObject({ status: 'skipped' });
    expect(await c.fila.claimNextPrint('b', 'computador-1')).toBeNull();
  });

  it('já saindo na impressora (ou de outra loja), não dá para cancelar', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    expect(await c.fila.cancelPrint('outra-loja', `${pedido.id}:auto`)).toBeNull();
    await c.fila.claimNextPrint('b', 'computador-1');
    expect(await c.fila.cancelPrint('b', `${pedido.id}:auto`)).toBeNull();
    expect((await c.trabalhos())[0].status).toBe('printing');
  });

  it('parada em "Imprimindo" porque o computador fechou no meio: dá para cancelar', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    const agora = Date.now();
    await c.fila.claimNextPrint('b', 'computador-1', agora);
    expect(await c.fila.cancelPrint('b', `${pedido.id}:auto`, agora + 1_000)).toBeNull();
    const cancelada = await c.fila.cancelPrint('b', `${pedido.id}:auto`, agora + c.fila.CLAIM_MS + 1);
    expect(cancelada).toMatchObject({ status: 'skipped' });
    expect(await c.fila.claimNextPrint('b', 'computador-2', agora + c.fila.CLAIM_MS + 2)).toBeNull();
  });

  it('a fila de uma loja não aparece para outra', async () => {
    const c = await iniciar();
    const pedido = await c.criar();
    expect(await c.fila.claimNextPrint('outra-loja', 'computador-1')).toBeNull();
    expect(await c.fila.retryPrint('outra-loja', `${pedido.id}:auto`)).toBeNull();
    expect(await c.fila.markOrderPrinted('outra-loja', pedido.id)).toBeNull();
  });
});

describe('rotas de impressão', () => {
  async function comServidor() {
    const c = await iniciar();
    const { createApp } = await import('../app');
    const { createSession } = await import('../auth/session');
    servidor = createApp().listen(0);
    await new Promise((resolve) => servidor!.once('listening', resolve));
    const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/printing`;
    const chamar = (metodo: string, caminho: string, corpo?: unknown, sessao: string | null = createSession('dono')) =>
      fetch(`${base}${caminho}`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', ...(sessao ? { 'x-session-token': sessao } : {}) },
        body: corpo === undefined ? undefined : JSON.stringify(corpo)
      });
    return { ...c, chamar };
  }

  it('sem login, nada; com login, o ciclo completo funciona', async () => {
    const c = await comServidor();
    const pedido = await c.criar();
    expect((await c.chamar('GET', '/jobs', undefined, null)).status).toBe(401);
    const pego = await (await c.chamar('POST', '/jobs/claim', { stationId: 'pc-1' })).json();
    expect(pego.order.id).toBe(pedido.id);
    const id = encodeURIComponent(pego.job.id);
    expect((await c.chamar('POST', `/jobs/${id}/result`, { stationId: 'pc-2', problem: null })).status).toBe(409);
    expect((await c.chamar('POST', `/jobs/${id}/result`, { stationId: 'pc-1', problem: null })).status).toBe(200);
    expect((await (await c.chamar('GET', '/jobs')).json())[0].status).toBe('sent');
  });

  it('computador sem identificação não pega comanda', async () => {
    const c = await comServidor();
    await c.criar();
    expect((await c.chamar('POST', '/jobs/claim', {})).status).toBe(400);
  });

  it('as configurações aceitam só origens conhecidas', async () => {
    const c = await comServidor();
    const salvo = await (
      await c.chamar('PUT', '/settings', { enabled: true, sources: ['whatsapp', 'inventada', 'pdv'] })
    ).json();
    expect(salvo).toEqual({
      enabled: true,
      sources: ['whatsapp', 'pdv'],
      logo: '',
      mode: 'single',
      sectors: [],
      fullCopy: true
    });
  });

  it('a logo da comanda: só imagem embutida, e continua ao salvar o resto', async () => {
    const c = await comServidor();
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    expect((await c.chamar('PUT', '/settings', { enabled: false, sources: [], logo })).status).toBe(200);
    const semLogo = await (await c.chamar('PUT', '/settings', { enabled: true, sources: ['pdv'] })).json();
    expect(semLogo.logo).toBe(logo);
    expect(
      (await c.chamar('PUT', '/settings', { enabled: true, sources: [], logo: 'https://x.com/a.png' })).status
    ).toBe(400);
    expect((await (await c.chamar('PUT', '/settings', { enabled: true, sources: [], logo: '' })).json()).logo).toBe('');
  });
});

describe('volta de impressão no computador', () => {
  const comanda = (id: string) => ({ job: { id } as PrintJob, order: {} as StorefrontOrder });

  it('imprime até a fila esvaziar e devolve o resultado de cada uma', async () => {
    const fila = [comanda('a'), comanda('b')];
    const resultados: [string, string | null][] = [];
    const impressas = await runPrintRound({
      claim: async () => fila.shift() ?? null,
      print: async ({ job }) => (job.id === 'b' ? 'Sem papel' : null),
      report: async (id, problema) => resultados.push([id, problema])
    });
    expect(impressas).toBe(1);
    expect(resultados).toEqual([
      ['a', null],
      ['b', 'Sem papel']
    ]);
  });

  it('erro inesperado na impressão vira problema, não derruba a volta', async () => {
    const fila = [comanda('a')];
    const resultados: (string | null)[] = [];
    await runPrintRound({
      claim: async () => fila.shift() ?? null,
      print: async () => {
        throw new Error('driver travou');
      },
      report: async (_id, problema) => resultados.push(problema)
    });
    expect(resultados).toEqual(['driver travou']);
  });

  it('avisa só o que precisa: erro, e comanda parada há mais de 2 minutos', () => {
    const agora = Date.parse('2026-11-05T12:00:00Z');
    const trabalho = (status: PrintJob['status'], minutos: number) =>
      ({ status, createdAt: new Date(agora - minutos * 60_000).toISOString() }) as PrintJob;
    const alertas = printQueueAlerts(
      [trabalho('sent', 10), trabalho('pending', 1), trabalho('pending', 3), trabalho('failed', 1)],
      agora
    );
    expect(alertas.stuck).toHaveLength(1);
    expect(alertas.failed).toHaveLength(1);
  });
});
