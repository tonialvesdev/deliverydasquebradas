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

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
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
  await repositorio.writeCollection('rede-entregadores', [entregador(A, 'Ana'), entregador(B, 'Beto')]);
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
  const como = (id: string) => {
    const token = criarSessaoRede(id);
    return Object.assign(
      (metodo: string, caminho: string, corpo?: unknown) =>
        chamar(metodo, `/api/rede/trabalho${caminho}`, corpo, { 'x-rede-token': token }),
      { token }
    );
  };
  const central = (caminho: string) =>
    chamar('GET', `/api/admin/rede${caminho}`, undefined, { 'x-session-token': createSession('ana') });
  return {
    loja,
    como,
    repositorio,
    central,
    base,
    sessaoLoja: createSession('dono'),
    sessaoAna: createSession('ana')
  };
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
    const ana = como(A);
    const beto = como(B);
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
    expect(comEntregador).toMatchObject({ deliveryMode: 'network', courierId: B, courierName: 'Beto' });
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
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p2/chamar');
    const [um, dois] = await Promise.all([ana('POST', '/ofertas/p2/aceitar'), ana('POST', '/ofertas/p2/aceitar')]);
    expect([um.status, dois.status].sort()).toEqual([200, 409]);
    expect((await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p2'))!.courierId).toBe(A);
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
    const ana = como(A);
    const beto = como(B);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await beto('POST', '/online', { online: true });
    await loja('POST', '/pedidos/p1/chamar');
    const aoVivo = await central('/ao-vivo');
    expect(aoVivo.status).toBe(200);
    expect(aoVivo.corpo.resumo).toMatchObject({ online: 2, procurando: 1, emEntrega: 0 });
    // Beto está online mas sem posição: aparece sem ponto no mapa.
    expect(aoVivo.corpo.online.find((item: { id: string }) => item.id === B).latitude).toBeUndefined();
    expect(aoVivo.corpo.chamadas[0]).toMatchObject({ pedido: 'p1', loja: 'Burguer do Zé', situacao: 'procurando' });
    await ana('POST', '/ofertas/p1/recusar');
    const ficha = await central(`/entregadores/${A}/ficha`);
    expect(ficha.corpo).toMatchObject({ online: true, ultimos30: { ofertas: 1, recusadas: 1, taxaDeAceite: 0 } });
    // Quem cuida da loja não vê a operação da rede.
    expect((await loja('GET', '/pedidos/p1')).status).toBe(200);
  });

  it('cliente ausente: espera de 10 min, foto perto do endereço e o entregador recebe a viagem', async () => {
    const { loja, como, repositorio, base } = await iniciar();
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p2/chamar');
    await ana('POST', '/ofertas/p2/aceitar');
    // Antes de chegar no cliente, não dá.
    expect((await ana('POST', '/entrega/ausente')).status).toBe(409);
    for (let i = 0; i < 3; i++) await ana('POST', '/entrega/avancar');
    const espera = await ana('POST', '/entrega/ausente');
    expect(espera.corpo.entrega.ausente.iniciadoEm).toBeTruthy();
    const servico = await import('../services/despachoRede');
    const foto = Buffer.alloc(3000, 7);
    const perto = { latitude: LOJA[0] + 0.01, longitude: LOJA[1] };
    // Cedo demais e longe do endereço: recusa.
    expect(await servico.encerrarClienteAusente(A, foto, perto)).toMatchObject({ status: 409 });
    const depois = Date.now() + 11 * 60_000;
    expect(
      await servico.encerrarClienteAusente(A, foto, { latitude: LOJA[0], longitude: LOJA[1] }, depois)
    ).toMatchObject({ status: 409 });
    const fim = await servico.encerrarClienteAusente(A, foto, perto, depois);
    expect(fim).toMatchObject({ chamada: { resultado: 'cliente_ausente', situacao: 'entregue' } });
    const pedido = await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p2');
    expect(pedido).toMatchObject({ status: 'cancelled', clienteAusente: { fotoEm: expect.any(String) } });
    // Recebe a viagem: conta nos ganhos.
    expect((await ana('GET', '/')).corpo.ganhos.hoje.entregas).toBe(1);
    // O cliente vê a foto pelo link do acompanhamento.
    const resposta = await fetch(`${base}/api/rede/ausencia/t-p2/foto`);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toBe('image/jpeg');
    expect((await fetch(`${base}/api/rede/ausencia/t-p1/foto`)).status).toBe(404);
  });

  it('chat: entregador com cliente, loja e suporte; contestação só com cliente ausente', async () => {
    const { loja, como, base, sessaoLoja, sessaoAna } = await iniciar();
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p1/chamar');
    await ana('POST', '/ofertas/p1/aceitar');
    const chat = async (metodo: string, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) => {
      const resposta = await fetch(`${base}/api/rede-chat${caminho}`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', ...cabecalhos },
        body: corpo === undefined ? undefined : JSON.stringify(corpo)
      });
      return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
    };
    const doEntregador = { 'x-rede-token': ana.token };
    expect((await chat('POST', '/entregador/p1/cliente', { texto: 'Cheguei' }, doEntregador)).status).toBe(200);
    // O cliente vê pelo link do acompanhamento e responde.
    const visto = await chat('GET', '/cliente/t-p1');
    expect(visto.corpo).toMatchObject({ disponivel: true, entregadorNome: 'Ana' });
    expect(visto.corpo.entregador.mensagens[0]).toMatchObject({ autor: 'entregador', texto: 'Cheguei' });
    expect(visto.corpo.contestacao).toBeUndefined();
    await chat('POST', '/cliente/t-p1/cliente', { texto: 'Já desço' });
    // Contestação só existe com cliente ausente.
    expect((await chat('POST', '/cliente/t-p1/contestacao', { texto: 'Oi' })).status).toBe(400);
    // Loja e entregador.
    await chat('POST', '/loja/p1', { texto: 'O pedido está no balcão' }, { 'x-session-token': sessaoLoja });
    const doApp = await chat('GET', '/entregador/p1?canal=loja', undefined, doEntregador);
    const porCanal = Object.fromEntries(doApp.corpo.conversas.map((item: { canal: string }) => [item.canal, item]));
    expect(porCanal.loja.mensagens[0].texto).toBe('O pedido está no balcão');
    expect(porCanal.cliente.naoLidas).toBe(1);
    // Suporte: o atendente vê e responde.
    await chat('POST', '/entregador/p1/suporte', { texto: 'O cliente não atende' }, doEntregador);
    const lista = await chat('GET', '/suporte', undefined, { 'x-session-token': sessaoAna });
    expect(lista.corpo.conversas[0]).toMatchObject({ id: 'p1:suporte', aguardando: true });
    await chat('POST', '/suporte/p1:suporte', { texto: 'Aguarde 10 min' }, { 'x-session-token': sessaoAna });
    expect((await chat('POST', '/suporte/p1:suporte/resolver', {}, { 'x-session-token': sessaoAna })).status).toBe(200);
    // Quem não é da entrega não entra; o lojista não acessa o suporte.
    expect((await chat('GET', '/entregador/p1', undefined, { 'x-rede-token': como(B).token })).status).toBe(404);
    expect((await chat('GET', '/suporte', undefined, { 'x-session-token': sessaoLoja })).status).toBe(403);
  });

  it('chamada automática: pedido de entrega em preparo chama sozinho, uma vez; a loja pode desligar', async () => {
    const { loja, como } = await iniciar();
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    const servico = await import('../services/despachoRede');
    expect((await loja('GET', '/automatico')).corpo).toEqual({ automatico: true });
    // Os pedidos do teste são de 03/12 12h: "agora" logo depois, dentro das 3 horas.
    const pouco = Date.parse('2026-12-03T12:30:00Z');
    expect(await servico.chamarSozinho('b1', pouco)).toBe(2);
    // Já chamados: não chama de novo.
    expect(await servico.chamarSozinho('b1', pouco)).toBe(0);
    expect((await loja('GET', '/pedidos/p1')).corpo.situacao).not.toBe('nenhuma');
    await loja('PUT', '/automatico', { automatico: false });
    expect((await loja('GET', '/automatico')).corpo).toEqual({ automatico: false });
    expect(await servico.chamarSozinho('b1', pouco)).toBe(0);
  });

  it('prazo de 20 s vencido passa a oferta para o próximo', async () => {
    const { loja, como } = await iniciar();
    const ana = como(A);
    const beto = como(B);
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

  it('check-in por QR: com o QR valendo, "cheguei na loja" só passa com o código; vencido, para de valer', async () => {
    const { loja, como, repositorio } = await iniciar();
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0] + 0.002, longitude: LOJA[1] });

    const ligado = await loja('PUT', '/checkin', { ligado: true, dias: 7 });
    expect(ligado.corpo).toMatchObject({ situacao: 'valendo', checkin: { ligado: true, dias: 7 } });
    const codigo: string = ligado.corpo.checkin.codigo;
    expect(codigo).toMatch(/^\d{6}$/);

    await loja('POST', '/pedidos/p2/chamar');
    const aceite = await ana('POST', '/ofertas/p2/aceitar');
    expect(aceite.corpo.entrega).toMatchObject({ etapa: 'indo_loja', pedeCheckin: true });

    expect((await ana('POST', '/entrega/avancar', {})).status).toBe(400);
    expect((await ana('POST', '/entrega/avancar', { checkin: '000000' === codigo ? '111111' : '000000' })).status).toBe(400);
    const chegou = await ana('POST', '/entrega/avancar', { checkin: `DDQ-CHECKIN:${codigo}` });
    expect(chegou.status).toBe(200);
    expect(chegou.corpo.entrega).toMatchObject({ etapa: 'na_loja', pedeCheckin: false });

    // QR vencido: o gestor vê "vencido" e o check-in deixa de ser exigido.
    await repositorio.writeCollection('rede-checkin', [
      { ...ligado.corpo.checkin, expiraEm: '2026-01-01T00:00:00Z' }
    ]);
    expect((await loja('GET', '/checkin')).corpo.situacao).toBe('vencido');
    const novo = await loja('POST', '/checkin/novo', { dias: 30 });
    expect(novo.corpo).toMatchObject({ situacao: 'valendo', checkin: { dias: 30 } });
  });


  it('cliente recusou: foto sem espera, provas para o suporte, decisão e débito do entregador', async () => {
    const { loja, como, repositorio, base, sessaoAna } = await iniciar();
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p2/chamar');
    await ana('POST', '/ofertas/p2/aceitar');
    for (let i = 0; i < 3; i++) await ana('POST', '/entrega/avancar');
    const servico = await import('../services/despachoRede');
    const perto = { latitude: LOJA[0] + 0.01, longitude: LOJA[1] };
    const fim = await servico.encerrarClienteAusente(A, Buffer.alloc(3000, 7), perto, Date.now(), 'recusou');
    expect(fim).toMatchObject({ chamada: { resultado: 'cliente_recusou', situacao: 'entregue' } });
    const pedido = await repositorio.findOne<StorefrontOrder>('storefront-orders', 'p2');
    expect(pedido).toMatchObject({ status: 'cancelled', clienteAusente: { tipo: 'recusou' } });

    const suporte = async (metodo: string, caminho: string, corpo?: unknown) => {
      const resposta = await fetch(`${base}/api/rede-chat/suporte${caminho}`, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', 'x-session-token': sessaoAna },
        body: corpo === undefined ? undefined : JSON.stringify(corpo)
      });
      return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
    };
    const provas = await suporte('GET', '/p2:contestacao/provas');
    expect(provas.corpo.provas).toMatchObject({ tipo: 'recusou', comProvas: true, recomendacao: 'manter' });
    expect((await suporte('POST', '/p2:contestacao/decidir', { decisao: 'qualquer' })).status).toBe(400);
    const decidida = await suporte('POST', '/p2:contestacao/decidir', { decisao: 'reembolso_debito' });
    expect(decidida.corpo.provas.decisao).toMatchObject({ decisao: 'reembolso_debito', por: 'Ana' });
    expect((await suporte('POST', '/p2:contestacao/decidir', { decisao: 'manter' })).status).toBe(409);
    expect(await repositorio.readCollection('rede-debitos')).toEqual([
      expect.objectContaining({ entregadorId: A, pedidoId: 'p2', centavos: 4800, situacao: 'aberto' })
    ]);
  });


  it('avaliação do entregador: loja depois da entrega (uma vez) e cliente junto com a nota do pedido', async () => {
    const { loja, como, base } = await iniciar();
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p2/chamar');
    await ana('POST', '/ofertas/p2/aceitar');
    expect((await loja('POST', '/pedidos/p2/avaliar', { nota: 5 })).status).toBe(409);
    for (let i = 0; i < 4; i++) await ana('POST', '/entrega/avancar');
    expect((await loja('POST', '/pedidos/p2/avaliar', { nota: 9 })).status).toBe(400);
    const avaliada = await loja('POST', '/pedidos/p2/avaliar', { nota: 5 });
    expect(avaliada.corpo).toMatchObject({ situacao: 'entregue', notaDaLoja: 5 });
    expect((await loja('POST', '/pedidos/p2/avaliar', { nota: 1 })).status).toBe(409);
    const review = await fetch(`${base}/api/storefront/public/orders/t-p2/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating: 5, entregador: 4 })
    });
    expect(review.status).toBe(201);
    expect((await ana('GET', '/nota')).corpo).toMatchObject({ media: 4.5, total: 2, lojas: 1, clientes: 1 });
  });


  it('repasse pela configuração da Central (base, km e adicional da noite)', async () => {
    const { loja, como, repositorio } = await iniciar();
    await repositorio.writeCollection('rede-config', [
      {
        id: 'geral',
        repasseBaseCentavos: 900,
        repasseKmIncluido: 0,
        repassePorKmCentavos: 0,
        noite: { ligado: true, aPartirDe: '00:00', ate: '23:59', centavos: 300 },
        chuva: { ligado: false, centavos: 0 },
        gorjeta: { ligada: true, opcoesCentavos: [200] }
      }
    ]);
    const ana = como(A);
    await ana('POST', '/online', { online: true });
    await ana('POST', '/posicao', { latitude: LOJA[0], longitude: LOJA[1] });
    await loja('POST', '/pedidos/p2/chamar');
    const chamada = await repositorio.findOne<{ id: string; repasseCentavos: number; adicionais?: unknown[] }>(
      'rede-chamadas',
      'p2'
    );
    expect(chamada).toMatchObject({ repasseCentavos: 1200, adicionais: [{ tipo: 'noite', centavos: 300 }] });
  });

});
