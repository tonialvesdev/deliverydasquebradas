import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, StorefrontDelivery, StorefrontOrder, User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

const LOJA: [number, number] = [-23.55, -46.63];
const entregador = (id: string, nome: string) => ({
  id,
  nome,
  telefone: '11999990000',
  cpf: '',
  nascimento: '',
  bairros: [],
  dias: [],
  turnos: [],
  documentos: [],
  veiculo: 'moto',
  situacao: 'aprovado',
  historico: [],
  criadoEm: '2026-12-01T00:00:00Z',
  atualizadoEm: '2026-12-01T00:00:00Z',
  senha: ''
});
const pedido = (id: string, extra: Partial<StorefrontOrder> = {}) =>
  ({
    id,
    publicToken: `t-${id}`,
    businessId: 'b1',
    orderNumber: 10,
    customerName: 'Cliente',
    customerPhone: '11988887777',
    fulfillment: 'delivery',
    address: {
      cep: '',
      street: 'Rua A',
      number: '10',
      complement: '',
      neighborhood: 'Vila Nova',
      city: 'SP',
      state: 'SP',
      latitude: LOJA[0] + 0.01,
      longitude: LOJA[1]
    },
    items: [{ productId: 'p', name: 'Lanche', quantity: 2, unitPrice: 20 }],
    subtotal: 40,
    deliveryFee: 8,
    total: 48,
    payment: 'pix',
    status: 'preparing',
    createdAt: '2026-12-03T12:00:00Z',
    updatedAt: '2026-12-03T12:00:00Z',
    ...extra
  }) as StorefrontOrder;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [
    { id: 'dono', name: 'Dono', email: 'dono@loja.test', businessId: 'b1' } as User,
    { id: 'ana', name: 'Ana', email: 'ana@ddq.test', staffRole: 'attendant' } as User
  ]);
  await repositorio.writeCollection<Business>('businesses', [
    { id: 'b1', userId: 'dono', name: 'Burguer do Zé', whatsapp: '11911112222' } as Business
  ]);
  await repositorio.writeCollection<StorefrontDelivery>('storefront-delivery', [
    {
      id: 'd1',
      businessId: 'b1',
      address: {
        cep: '',
        street: 'Rua da Loja',
        number: '1',
        complement: '',
        neighborhood: 'Centro',
        city: 'SP',
        state: 'SP',
        center: LOJA
      },
      zones: [],
      updatedAt: ''
    }
  ]);
  await repositorio.writeCollection('rede-entregadores', [entregador('a', 'Ana'), entregador('b', 'Beto')]);
  await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
    pedido('p1', { pixOnline: true }),
    pedido('p2', { orderNumber: 11, payment: 'cash' })
  ]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  const { criarSessaoRede } = await import('../services/redeEntregadores');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...cabecalhos },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
  };
  const loja = (metodo: string, caminho: string, corpo?: unknown) =>
    chamar(metodo, `/api/rede-loja${caminho}`, corpo, { 'x-session-token': createSession('dono') });
  const como = (id: string) => (metodo: string, caminho: string, corpo?: unknown) =>
    chamar(metodo, `/api/rede/trabalho${caminho}`, corpo, { 'x-rede-token': criarSessaoRede(id) });
  const central = (caminho: string) =>
    chamar('GET', `/api/admin/rede${caminho}`, undefined, { 'x-session-token': createSession('ana') });
  return { loja, como, repositorio, central };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-despacho-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('entregas da rede', () => {
  it('sem ninguém online a loja vê que não há entregador; nada é prometido', async () => {
    const { loja } = await iniciar();
    expect((await loja('GET', '/pedidos/p1')).corpo).toMatchObject({ situacao: 'nenhuma', disponiveis: 0 });
    const chamada = await loja('POST', '/pedidos/p1/chamar');
    expect(chamada.corpo).toMatchObject({ situacao: 'sem_entregador', tentativas: 0 });
  });

  it('loja chama → A recusa → B aceita → retira → entrega com o código', async () => {
    const { loja, como, repositorio } = await iniciar();
    const ana = como('a');
    const beto = como('b');
    for (const [quem, dLat] of [
      [ana, 0.002],
      [beto, 0.004]
    ] as const) {
      await quem('POST', '/online', { online: true });
      expect((await quem('POST', '/posicao', { latitude: LOJA[0] + dLat, longitude: LOJA[1] })).corpo.guardada).toBe(
        true
      );
    }
    const chamada = await loja('POST', '/pedidos/p1/chamar');
    expect(chamada.corpo).toMatchObject({ situacao: 'procurando', tentativas: 1 });

    // A oferta vai primeiro para quem está mais perto, só com o bairro do cliente.
    const ofertaAna = (await ana('GET', '/')).corpo.oferta;
    expect(ofertaAna).toMatchObject({ pedido: 'p1', loja: 'Burguer do Zé', bairroCliente: 'Vila Nova' });
    expect(ofertaAna).not.toHaveProperty('endereco');
    expect((await beto('GET', '/')).corpo.oferta).toBeUndefined();

    expect((await ana('POST', '/ofertas/p1/recusar')).status).toBe(204);
    expect((await ana('GET', '/')).corpo.oferta).toBeUndefined();
    expect((await beto('GET', '/')).corpo.oferta.pedido).toBe('p1');
    // Quem recusou não aceita depois.
    expect((await ana('POST', '/ofertas/p1/aceitar')).status).toBe(409);

    const aceite = await beto('POST', '/ofertas/p1/aceitar');
    expect(aceite.status).toBe(200);
    expect(aceite.corpo.entrega).toMatchObject({
      etapa: 'indo_loja',
      exigeCodigo: true,
      cliente: { endereco: 'Rua A, 10 · Vila Nova' },
      cobranca: { pago: true }
    });
    const comEntregador = await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p1');
    expect(comEntregador).toMatchObject({ deliveryMode: 'network', courierId: 'b', courierName: 'Beto' });
    expect(comEntregador!.deliveryCode).toMatch(/^\d{4}$/);
    expect(comEntregador!.platformMargin).toBe(Math.round((8 - comEntregador!.courierPayout!) * 100) / 100);
    expect((await loja('GET', '/pedidos/p1')).corpo).toMatchObject({
      situacao: 'aceita',
      entregador: { nome: 'Beto', etapa: 'Indo até a loja' }
    });

    expect((await beto('POST', '/entrega/avancar')).corpo.entrega.etapa).toBe('na_loja');
    expect((await beto('POST', '/entrega/avancar')).corpo.entrega.etapa).toBe('retirado');
    expect((await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p1'))!.status).toBe('delivery');
    expect((await beto('POST', '/entrega/avancar')).corpo.entrega.etapa).toBe('no_cliente');
    const errado = await beto('POST', '/entrega/avancar', {
      codigo: '0000' === comEntregador!.deliveryCode ? '1111' : '0000'
    });
    expect(errado.status).toBe(400);
    const entregue = await beto('POST', '/entrega/avancar', { codigo: comEntregador!.deliveryCode });
    expect(entregue.status).toBe(200);
    const final = await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p1');
    expect(final).toMatchObject({ status: 'finished' });
    expect(final!.deliveredAt).toBeTruthy();

    const trabalho = (await beto('GET', '/')).corpo;
    expect(trabalho.entrega).toBeUndefined();
    expect(trabalho.ganhos.hoje.entregas).toBe(1);
    expect((await beto('GET', '/corridas')).corpo.corridas[0]).toMatchObject({ pedido: 'p1', loja: 'Burguer do Zé' });
  });

  it('dois aceites ao mesmo tempo: só um vence; a loja desiste e o entregador é avisado', async () => {
    const { loja, como, repositorio } = await iniciar();
    const ana = como('a');
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p2/chamar');
    const [um, dois] = await Promise.all([ana('POST', '/ofertas/p2/aceitar'), ana('POST', '/ofertas/p2/aceitar')]);
    expect([um.status, dois.status].sort()).toEqual([200, 409]);
    expect((await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p2'))!.courierId).toBe('a');
    // Pago na entrega: sem código, e o app mostra quanto cobrar.
    const entrega = (await ana('GET', '/')).corpo.entrega;
    expect(entrega).toMatchObject({ exigeCodigo: false, cobranca: { pago: false, valor: 48, forma: 'Dinheiro' } });
    // A loja desiste da chamada antes de o entregador pegar o pedido: ele é avisado uma vez.
    expect((await loja('DELETE', '/pedidos/p2')).status).toBe(200);
    const pedido = await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p2');
    expect(pedido!.courierId).toBeUndefined();
    expect((await ana('GET', '/')).corpo).toMatchObject({ aviso: 'A loja cancelou a chamada.' });
    const depois = (await ana('GET', '/')).corpo;
    expect(depois).not.toHaveProperty('entrega');
    expect(depois).not.toHaveProperty('aviso');
  });

  it('Central: operação ao vivo e ficha do entregador', async () => {
    const { loja, como, central } = await iniciar();
    const ana = como('a');
    const beto = como('b');
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await beto('POST', '/online', { online: true });
    await loja('POST', '/pedidos/p1/chamar');
    const aoVivo = await central('/ao-vivo');
    expect(aoVivo.status).toBe(200);
    expect(aoVivo.corpo.resumo).toMatchObject({ online: 2, procurando: 1, emEntrega: 0 });
    // Beto está online mas sem posição: aparece sem ponto no mapa.
    expect(aoVivo.corpo.online.find((item: { id: string }) => item.id === 'b').latitude).toBeUndefined();
    expect(aoVivo.corpo.chamadas[0]).toMatchObject({ pedido: 'p1', loja: 'Burguer do Zé', situacao: 'procurando' });
    await ana('POST', '/ofertas/p1/recusar');
    const ficha = await central('/entregadores/a/ficha');
    expect(ficha.corpo).toMatchObject({ online: true, ultimos30: { ofertas: 1, recusadas: 1, taxaDeAceite: 0 } });
    // Quem cuida da loja não vê a operação da rede.
    expect((await loja('GET', '/pedidos/p1')).status).toBe(200);
  });

  it('prazo de 20 s vencido passa a oferta para o próximo', async () => {
    const { loja, como } = await iniciar();
    const ana = como('a');
    const beto = como('b');
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await beto('POST', '/online', { online: true });
    await beto('POST', '/posicao', { latitude: LOJA[0] + 0.01, longitude: LOJA[1] });
    await loja('POST', '/pedidos/p1/chamar');
    const { processarPrazos } = await import('../services/despachoRede');
    await processarPrazos(Date.now() + 21_000);
    expect((await beto('GET', '/')).corpo.oferta?.pedido).toBe('p1');
    expect((await ana('GET', '/')).corpo.oferta).toBeUndefined();
  });
});
