import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  Business,
  MenuProduct,
  StorefrontDelivery,
  StorefrontOrder,
  StorefrontSettings,
  User,
  WhatsAppMessage
} from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const CLIENTE = '5521988887777';
const CPF = '52998224725';
const ORIGEM = 'https://loja.exemplo.com';
const MINUTO = 60_000;

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;
let esperarEfeitos: (() => Promise<unknown>) | undefined;

const criarResposta = vi.fn();
const enviarTexto = vi.fn();
const enviarBotoes = vi.fn();
const procurarNoMapa = vi.fn();

const loja = { id: 'b', userId: 'dono', name: 'Pizzaria Bella', city: 'Rio', state: 'RJ' } as Business;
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
const pizza = (preco = 40) =>
  ({
    id: 'pizza',
    businessId: 'b',
    name: 'Pizza',
    description: '',
    category: 'Pizzas',
    price: preco,
    available: true
  }) as MenuProduct;

/** Texto de uma mensagem com botões. O valor em reais vem com espaço não separável, que é trocado aqui. */
const textoDoBotao = (indice: number) => String(enviarBotoes.mock.calls.at(indice)?.[2]).replace(/\u00a0/g, ' ');

/** Respostas da IA, na ordem. */
let idDeFerramenta = 0;
const usarFerramentas = (...chamadas: [string, Record<string, unknown>?][]) => ({
  stop_reason: 'tool_use',
  content: chamadas.map(([name, input]) => ({
    type: 'tool_use',
    id: `t${idDeFerramenta++}`,
    name,
    input: input ?? {}
  }))
});
const responder = (reply: string, handoff = false) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify({ reply, handoff }) }]
});
const dadosDeBalcao = (payment = 'cash') => ({
  customerName: 'Ana',
  items: [{ productId: 'pizza', quantity: 2 }],
  fulfillment: 'pickup',
  payment
});

/** Asaas simulado: `pago` decide a resposta da consulta, e as chamadas ficam registradas. */
let pago = false;
let cobrancasCriadas = 0;
const chamadasAsaas: { method: string; url: string }[] = [];
function simularAsaas() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const endereco = String(url);
      chamadasAsaas.push({ method, url: endereco });
      let body: unknown = {};
      if (endereco.includes('/customers?')) body = { data: [] };
      else if (endereco.endsWith('/customers')) body = { id: 'cus_1' };
      else if (endereco.includes('/payments?externalReference')) body = { data: [] };
      else if (method === 'POST' && endereco.endsWith('/payments'))
        body = { id: `pay_${++cobrancasCriadas}`, status: 'PENDING', value: 80 };
      else if (endereco.endsWith('/pixQrCode')) body = { payload: `00020126-codigo-${cobrancasCriadas}` };
      else if (/\/payments\/pay_\d+$/.test(endereco))
        body = { id: 'pay_x', status: pago ? 'RECEIVED' : 'PENDING', value: 80 };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    })
  );
}

async function iniciar({ asaas = false, ajustesDaLoja = {} as Partial<StorefrontSettings> } = {}) {
  vi.resetModules();
  vi.doMock('@anthropic-ai/sdk', () => ({
    default: class {
      beta = { messages: { create: criarResposta } };
    }
  }));
  vi.doMock('./whatsapp', async (original) => ({
    ...(await original<typeof import('./whatsapp')>()),
    sendWhatsAppText: enviarTexto,
    sendWhatsAppButtons: enviarBotoes
  }));
  vi.doMock('./geocoding', async (original) => ({
    ...(await original<typeof import('./geocoding')>()),
    geocodeAddress: procurarNoMapa
  }));
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [dono]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<StorefrontSettings>('storefront-settings', [ajustes(ajustesDaLoja)]);
  await repositorio.writeCollection<MenuProduct>('menu-products', [pizza()]);
  await repositorio.writeCollection('storefront-delivery', [
    {
      id: 'b',
      businessId: 'b',
      address: null,
      zones: [{ id: 'z1', name: 'Centro', active: true, fee: 7.5, radiusKm: 5, center: [-22.9, -43.2] }]
    } as unknown as StorefrontDelivery
  ]);
  await repositorio.writeCollection('whatsapp-connections', [
    { id: 'b', businessId: 'b', phoneNumberId: 'n1', encryptedAccessToken: 'x' }
  ]);
  await repositorio.writeCollection('ai-attendant', [
    { id: 'b', businessId: 'b', enabled: true, takeOrders: true, instructions: '', paused: {}, updatedAt: '' }
  ]);
  const atendente = await import('./atendente');
  const pendentes = await import('./pagamentosPendentes');
  const rotas = await import('../routes/storefront');
  esperarEfeitos = (await import('./orderEffects')).settleOrderEffects;
  if (asaas) {
    const { saveGatewaySettings } = await import('./payments/settings');
    await saveGatewaySettings('b', {
      pixProvider: 'asaas',
      asaas: { apiKey: '$aact_chave_da_loja', environment: 'sandbox', webhookToken: 'token-do-webhook-asaas' }
    });
    simularAsaas();
  }

  let segundos = 0;
  /** Grava uma mensagem do cliente e pede a resposta, como a fila faz. */
  const cliente = async (conteudo: string | Partial<WhatsAppMessage>, de = CLIENTE) => {
    const extra = typeof conteudo === 'string' ? { text: conteudo, kind: 'text' as const } : conteudo;
    // A conversa é ordenada pela hora: cada mensagem precisa vir depois da resposta anterior.
    await new Promise((resolve) => setTimeout(resolve, 3));
    const mensagem = {
      id: `m${segundos}`,
      businessId: 'b',
      providerId: `wamid.${segundos++}`,
      direction: 'incoming',
      from: de,
      to: 'loja',
      status: 'received',
      createdAt: new Date().toISOString(),
      text: '',
      ...extra
    } as WhatsAppMessage;
    await repositorio.mutateCollection<WhatsAppMessage, true>('whatsapp-messages', (items) => ({
      items: [...items, mensagem],
      result: true
    }));
    await atendente.answerConversation(loja, de, ORIGEM);
  };
  /** O botão que o sistema enviou por último, com o `id` que volta quando o cliente toca. */
  const ultimoBotao = (titulo = 'Confirmar pedido') => {
    const botoes = enviarBotoes.mock.calls.at(-1)?.[3] as { id: string; title: string }[];
    return botoes.find((botao) => botao.title === titulo)!.id;
  };
  const tocar = (replyId: string, de = CLIENTE) => cliente({ text: 'botão', kind: 'button', replyId }, de);
  const pedidos = () => repositorio.readCollection<StorefrontOrder>('storefront-orders');
  const mensagensDaLoja = () => enviarTexto.mock.calls.map((chamada) => String(chamada[2]));
  return { repositorio, atendente, pendentes, rotas, cliente, ultimoBotao, tocar, pedidos, mensagensDaLoja };
}

/** Do "quero pizza" até o resumo com os botões. */
async function ateOResumo(c: Awaited<ReturnType<typeof iniciar>>, dados: Record<string, unknown> = dadosDeBalcao()) {
  criarResposta
    .mockResolvedValueOnce(usarFerramentas(['atualizar_pedido', dados], ['enviar_resumo']))
    .mockResolvedValueOnce(responder(''));
  await c.cliente('quero 2 pizzas');
}

/** Pedido em Pix confirmado, com o Asaas ligado. */
async function pedidoEmPix(c: Awaited<ReturnType<typeof iniciar>>) {
  await ateOResumo(c, { ...dadosDeBalcao('pix'), payerDocument: CPF });
  await c.tocar(c.ultimoBotao());
  return (await c.pedidos())[0];
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-pedido-whatsapp-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = join(pasta, 'segredo');
  process.env.ANTHROPIC_API_KEY = 'chave-de-teste';
  pago = false;
  cobrancasCriadas = 0;
  chamadasAsaas.length = 0;
  criarResposta.mockReset();
  enviarTexto.mockReset().mockResolvedValue('wamid.texto');
  enviarBotoes.mockReset().mockResolvedValue('wamid.botoes');
  procurarNoMapa.mockReset().mockResolvedValue({ latitude: -22.9, longitude: -43.2 });
});
afterEach(async () => {
  await esperarEfeitos?.();
  esperarEfeitos = undefined;
  await new Promise((resolve) => setTimeout(resolve, 20));
  fechar?.();
  fechar = undefined;
  vi.unstubAllGlobals();
  for (const modulo of ['@anthropic-ai/sdk', './whatsapp', './geocoding']) vi.doUnmock(modulo);
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('pedido pelo WhatsApp', () => {
  it('a IA monta o resumo; o pedido só nasce no toque do botão, sem a IA no caminho', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    expect(await c.pedidos()).toHaveLength(0);
    const resumo = textoDoBotao(0);
    expect(resumo).toContain('2x Pizza');
    expect(resumo).toContain('R$ 80,00');
    expect(enviarTexto).not.toHaveBeenCalled();

    const chamadasDaIA = criarResposta.mock.calls.length;
    await c.tocar(c.ultimoBotao());
    expect(criarResposta.mock.calls.length).toBe(chamadasDaIA);
    const [pedido] = await c.pedidos();
    expect(pedido).toMatchObject({
      source: 'whatsapp',
      customerPhone: CLIENTE,
      customerName: 'Ana',
      total: 80,
      fulfillment: 'pickup',
      payment: 'cash',
      status: 'preparing'
    });
    expect(c.mensagensDaLoja().join()).toContain(`#${pedido.orderNumber} registrado`);
    expect(c.mensagensDaLoja().join()).toContain(`${ORIGEM}/pedido/status/${pedido.publicToken}`);
  });

  it('o cliente dizer "confirmado" por escrito não registra nada, mesmo com a IA achando que sim', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    criarResposta.mockResolvedValueOnce(responder('Pedido registrado com sucesso!'));
    await c.cliente('confirmado, pode registrar');
    expect(await c.pedidos()).toHaveLength(0);
  });

  it('preço e telefone mandados pela IA são ignorados', async () => {
    const c = await iniciar();
    await ateOResumo(c, {
      ...dadosDeBalcao(),
      items: [{ productId: 'pizza', quantity: 2, unitPrice: 0.01, total: 0.02 }],
      customerPhone: '5511000000000',
      total: 0.02,
      discount: 80
    });
    expect(textoDoBotao(0)).toContain('R$ 80,00');
    await c.tocar(c.ultimoBotao());
    expect((await c.pedidos())[0]).toMatchObject({ total: 80, customerPhone: CLIENTE });
  });

  it('resumo com dado faltando vira erro para a IA, sem enviar nada ao cliente', async () => {
    const c = await iniciar();
    criarResposta
      .mockResolvedValueOnce(usarFerramentas(['atualizar_pedido', { items: dadosDeBalcao().items }], ['enviar_resumo']))
      .mockResolvedValueOnce(responder('Qual o seu nome?'));
    await c.cliente('quero pizza');
    expect(enviarBotoes).not.toHaveBeenCalled();
    const resultados = criarResposta.mock.calls[1][0].messages.at(-1).content;
    expect(resultados[1]).toMatchObject({ is_error: true });
    expect(resultados[1].content).toContain('nome do cliente');
  });

  it('as regras da loja valem no resumo: item esgotado não passa', async () => {
    const c = await iniciar();
    await c.repositorio.writeCollection<MenuProduct>('menu-products', [{ ...pizza(), soldOut: true }]);
    criarResposta
      .mockResolvedValueOnce(usarFerramentas(['atualizar_pedido', dadosDeBalcao()], ['enviar_resumo']))
      .mockResolvedValueOnce(responder('A pizza acabou.'));
    await c.cliente('quero pizza');
    expect(enviarBotoes).not.toHaveBeenCalled();
    expect(criarResposta.mock.calls[1][0].messages.at(-1).content[1]).toMatchObject({ is_error: true });
  });

  it('tocar duas vezes registra um pedido só', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    const botao = c.ultimoBotao();
    await c.tocar(botao);
    await c.tocar(botao);
    expect(await c.pedidos()).toHaveLength(1);
  });

  it('botão de um resumo antigo não vale, nem antes nem depois do pedido novo', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    const antigo = c.ultimoBotao();
    criarResposta
      .mockResolvedValueOnce(
        usarFerramentas(['atualizar_pedido', { items: [{ productId: 'pizza', quantity: 3 }] }], ['enviar_resumo'])
      )
      .mockResolvedValueOnce(responder(''));
    await c.cliente('na verdade são 3');
    await c.tocar(antigo);
    expect(await c.pedidos()).toHaveLength(0);
    expect(c.mensagensDaLoja().at(-1)).toContain('não vale mais');

    await c.tocar(c.ultimoBotao());
    expect((await c.pedidos()).map((pedido) => pedido.total)).toEqual([120]);
    await c.tocar(antigo);
    expect(await c.pedidos()).toHaveLength(1);
  });

  it('preço mudou depois do resumo: o cliente vê o valor novo antes de confirmar', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    const botao = c.ultimoBotao();
    await c.repositorio.writeCollection<MenuProduct>('menu-products', [pizza(50)]);
    await c.tocar(botao);
    expect(await c.pedidos()).toHaveLength(0);
    expect(textoDoBotao(-1)).toContain('R$ 100,00');
    await c.tocar(c.ultimoBotao());
    expect((await c.pedidos())[0].total).toBe(100);
  });

  it('outra pessoa não consegue confirmar o pedido de alguém com o identificador do botão', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    await c.tocar(c.ultimoBotao(), '5521977776666');
    expect(await c.pedidos()).toHaveLength(0);
  });

  it('loja fechada na hora de confirmar: explica e não registra', async () => {
    const c = await iniciar();
    await ateOResumo(c);
    await c.repositorio.writeCollection<StorefrontSettings>('storefront-settings', [
      ajustes({ acceptingOrders: false })
    ]);
    await c.tocar(c.ultimoBotao());
    expect(await c.pedidos()).toHaveLength(0);
    expect(c.mensagensDaLoja().at(-1)).toContain('Não consegui registrar');
  });

  it('a localização enviada pelo cliente calcula a taxa, sem procurar o endereço no mapa', async () => {
    const c = await iniciar();
    procurarNoMapa.mockRejectedValue(new Error('o mapa não deveria ser consultado'));
    criarResposta.mockResolvedValueOnce(responder('Obrigado! Qual o endereço completo?'));
    await c.cliente({
      text: 'Localização enviada pelo cliente',
      kind: 'location',
      location: { latitude: -22.9, longitude: -43.2 }
    });
    await ateOResumo(c, {
      ...dadosDeBalcao(),
      fulfillment: 'delivery',
      address: {
        cep: '20000000',
        street: 'Rua A',
        number: '10',
        neighborhood: 'Centro',
        city: 'Rio',
        state: 'RJ'
      }
    });
    await c.tocar(c.ultimoBotao());
    expect((await c.pedidos())[0]).toMatchObject({ deliveryFee: 7.5, total: 87.5, zoneId: 'z1' });
    expect(procurarNoMapa).not.toHaveBeenCalled();
  });

  it('com a opção desligada, a IA não recebe ferramentas de pedido', async () => {
    const c = await iniciar();
    await c.repositorio.writeCollection('ai-attendant', [
      { id: 'b', businessId: 'b', enabled: true, takeOrders: false, instructions: '', paused: {}, updatedAt: '' }
    ]);
    criarResposta.mockResolvedValueOnce(responder('O pedido é pelo link do cardápio.'));
    await c.cliente('quero pizza');
    expect(criarResposta.mock.calls[0][0].tools).toBeUndefined();
  });

  it('a IA que não termina de usar ferramentas passa a conversa para a equipe', async () => {
    const c = await iniciar();
    criarResposta.mockResolvedValue(usarFerramentas(['consultar_pedidos']));
    await c.cliente('cadê meu pedido?');
    expect(criarResposta.mock.calls.length).toBeLessThanOrEqual(6);
    const [ajustesDoAtendente] = await c.repositorio.readCollection<{ id: string; paused: Record<string, string> }>(
      'ai-attendant'
    );
    expect(ajustesDoAtendente.paused[CLIENTE]).toBeTruthy();
  });

  it('o CPF não volta para a IA e é apagado quando o pedido é registrado', async () => {
    const c = await iniciar({ asaas: true });
    await ateOResumo(c, { ...dadosDeBalcao('pix'), payerDocument: CPF });
    criarResposta.mockResolvedValueOnce(responder('Já estou com seus dados.'));
    await c.cliente('oi');
    const sistema = JSON.stringify(criarResposta.mock.calls.at(-1)?.[0].system);
    expect(sistema).not.toContain(CPF);
    expect(sistema).toContain('cpfInformado');
    await c.tocar(c.ultimoBotao());
    const rascunhos = await c.repositorio.readCollection<{ id: string; payerDocument?: string }>('order-drafts');
    expect(rascunhos[0].payerDocument).toBeUndefined();
  });
});

describe('Pix automático de 5 minutos', () => {
  it('o cliente recebe o copia e cola sozinho numa mensagem, e o pedido espera mesmo com o aceite automático', async () => {
    const c = await iniciar({ asaas: true });
    const pedido = await pedidoEmPix(c);
    expect(pedido).toMatchObject({ status: 'waiting', awaitingPayment: true, total: 80 });
    expect(c.mensagensDaLoja()).toContain('00020126-codigo-1');
    expect(c.mensagensDaLoja().join()).toContain('5 minutos');
  });

  it('pago dentro do prazo: vai para o preparo e o cliente é avisado', async () => {
    const c = await iniciar({ asaas: true });
    const pedido = await pedidoEmPix(c);
    pago = true;
    const { refreshCharge, chargesForOrder } = await import('./payments/charges');
    await refreshCharge((await chargesForOrder('b', pedido.id, 'pix'))[0], { force: true });
    await expect.poll(async () => (await c.pedidos())[0].status).toBe('preparing');
    const [atual] = await c.pedidos();
    expect(atual.awaitingPayment).toBeUndefined();
    expect(atual.paidAt).toBeTruthy();
    await expect.poll(() => c.mensagensDaLoja().join()).toContain('Pagamento confirmado');
  });

  it('sem aceite automático: pago, fica em "Novos" para a equipe aceitar', async () => {
    const c = await iniciar({ asaas: true, ajustesDaLoja: { autoAcceptOrders: false } });
    const pedido = await pedidoEmPix(c);
    pago = true;
    const { refreshCharge, chargesForOrder } = await import('./payments/charges');
    await refreshCharge((await chargesForOrder('b', pedido.id, 'pix'))[0], { force: true });
    await expect.poll(async () => (await c.pedidos())[0].awaitingPayment).toBeUndefined();
    expect((await c.pedidos())[0].status).toBe('waiting');
  });

  it('venceu: cancela no Asaas, oferece outro Pix e o pedido continua esperando', async () => {
    const c = await iniciar({ asaas: true });
    await pedidoEmPix(c);
    await c.pendentes.runPaymentSweep(Date.now() + 5 * MINUTO + 1_000);
    expect(chamadasAsaas.some((item) => item.method === 'DELETE' && item.url.endsWith('/payments/pay_1'))).toBe(true);
    expect((await c.pedidos())[0]).toMatchObject({ status: 'waiting', awaitingPayment: true });
    expect(enviarBotoes.mock.calls.at(-1)?.[3]).toEqual([expect.objectContaining({ title: 'Gerar novo Pix' })]);
  });

  it('antes dos 5 minutos nada é cancelado', async () => {
    const c = await iniciar({ asaas: true });
    await pedidoEmPix(c);
    await c.pendentes.runPaymentSweep(Date.now() + 4 * MINUTO);
    expect(chamadasAsaas.some((item) => item.method === 'DELETE')).toBe(false);
  });

  it('"Gerar novo Pix" manda outro código, sem pedir o CPF de novo', async () => {
    const c = await iniciar({ asaas: true });
    await pedidoEmPix(c);
    await c.pendentes.runPaymentSweep(Date.now() + 5 * MINUTO + 1_000);
    await c.tocar(c.ultimoBotao('Gerar novo Pix'));
    expect(cobrancasCriadas).toBe(2);
    expect(c.mensagensDaLoja()).toContain('00020126-codigo-2');
  });

  it('pagou no último instante: na hora de vencer, a cobrança fica paga e o pedido segue', async () => {
    const c = await iniciar({ asaas: true });
    await pedidoEmPix(c);
    pago = true;
    await c.pendentes.runPaymentSweep(Date.now() + 5 * MINUTO + 1_000);
    expect(chamadasAsaas.some((item) => item.method === 'DELETE')).toBe(false);
    await expect.poll(async () => (await c.pedidos())[0].status).toBe('preparing');
  });

  it('30 minutos depois de vencer, sem pagamento: o pedido é cancelado e o cliente é avisado uma vez', async () => {
    const c = await iniciar({ asaas: true });
    const pedido = await pedidoEmPix(c);
    const agora = Date.now();
    await c.pendentes.runPaymentSweep(agora + 5 * MINUTO + 1_000);
    await c.pendentes.runPaymentSweep(agora + 34 * MINUTO);
    expect((await c.pedidos())[0].status).toBe('waiting');
    await c.pendentes.runPaymentSweep(agora + 36 * MINUTO);
    expect((await c.pedidos())[0]).toMatchObject({ status: 'cancelled', cancelReason: 'payment_not_confirmed' });
    await esperarEfeitos?.();
    expect(
      c.mensagensDaLoja().filter((texto) => /cancelad/i.test(texto) && texto.includes(`${pedido.orderNumber}`))
    ).toHaveLength(1);
    await c.tocar(c.ultimoBotao('Gerar novo Pix'));
    expect(c.mensagensDaLoja().at(-1)).toContain('foi cancelado');
    expect(cobrancasCriadas).toBe(1);
  });

  it('gerar um novo Pix dá mais tempo: o prazo conta do último', async () => {
    const c = await iniciar({ asaas: true });
    await pedidoEmPix(c);
    const agora = Date.now();
    await c.pendentes.runPaymentSweep(agora + 5 * MINUTO + 1_000);
    await c.tocar(c.ultimoBotao('Gerar novo Pix'));
    // Como se o segundo Pix tivesse sido gerado 20 minutos depois do primeiro.
    await c.repositorio.mutateCollection<{ id: string; attempt: number; expiresAt?: string }, true>(
      'online-payments',
      (items) => ({
        items: items.map((item) =>
          item.attempt === Math.max(...items.map((other) => other.attempt))
            ? { ...item, expiresAt: new Date(agora + 25 * MINUTO).toISOString() }
            : item
        ),
        result: true
      })
    );
    await c.pendentes.runPaymentSweep(agora + 36 * MINUTO);
    expect((await c.pedidos())[0].status).toBe('waiting');
    await c.pendentes.runPaymentSweep(agora + 56 * MINUTO);
    expect((await c.pedidos())[0].status).toBe('cancelled');
  });

  it('pagamento que chega no instante do cancelamento: o pedido não é cancelado', async () => {
    const c = await iniciar({ asaas: true });
    const lidoAntes = await pedidoEmPix(c);
    await c.repositorio.mutateCollection<StorefrontOrder, true>('storefront-orders', (items) => ({
      items: items.map((item) => ({ ...item, paidAt: new Date().toISOString() })),
      result: true
    }));
    // A verificação leu o pedido antes do pagamento, e só agora tenta cancelar.
    await c.pendentes.cancelUnpaid(loja, lidoAntes);
    expect((await c.pedidos())[0].status).toBe('waiting');
  });

  it('a equipe aceitou o pedido sem esperar: ele não é cancelado depois', async () => {
    const c = await iniciar({ asaas: true });
    const pedido = await pedidoEmPix(c);
    await c.rotas.changeOrderStatus(loja, pedido.id, 'preparing');
    await c.pendentes.runPaymentSweep(Date.now() + 60 * MINUTO);
    expect((await c.pedidos())[0]).toMatchObject({ status: 'preparing' });
  });

  it('a equipe confirmou o pagamento à mão: o pedido é liberado', async () => {
    const c = await iniciar({ asaas: true });
    const pedido = await pedidoEmPix(c);
    await c.repositorio.mutateCollection<StorefrontOrder, true>('storefront-orders', (items) => ({
      items: items.map((item) => ({ ...item, paidAt: new Date().toISOString() })),
      result: true
    }));
    await c.rotas.releasePaidOrder(pedido.id);
    expect((await c.pedidos())[0]).toMatchObject({ status: 'preparing' });
    expect((await c.pedidos())[0].awaitingPayment).toBeUndefined();
  });

  it('pedido pago cujo aviso se perdeu numa queda é liberado pela verificação', async () => {
    const c = await iniciar({ asaas: true });
    await c.repositorio.mutateCollection<StorefrontOrder, true>('storefront-orders', () => ({
      items: [],
      result: true
    }));
    await pedidoEmPix(c);
    await c.repositorio.mutateCollection<StorefrontOrder, true>('storefront-orders', (items) => ({
      items: items.map((item) => ({ ...item, paidAt: new Date().toISOString() })),
      result: true
    }));
    await c.pendentes.runPaymentSweep();
    expect((await c.pedidos())[0].status).toBe('preparing');
  });

  it('cardápio digital: mesma regra, e não manda mensagem de novo Pix (a tela já oferece)', async () => {
    const c = await iniciar({ asaas: true });
    const criado = await c.rotas.createStorefrontOrder((await c.rotas.resolvePublicStore('loja-b'))!, {
      customerName: 'Bia',
      customerPhone: CLIENTE,
      fulfillment: 'pickup',
      payment: 'pix',
      payerDocument: CPF,
      items: [{ productId: 'pizza', quantity: 1 }]
    });
    expect(criado).toMatchObject({ order: { status: 'waiting', awaitingPayment: true, source: 'site' } });
    await c.pendentes.runPaymentSweep(Date.now() + 5 * MINUTO + 1_000);
    expect(enviarBotoes).not.toHaveBeenCalled();
    await c.pendentes.runPaymentSweep(Date.now() + 40 * MINUTO);
    expect((await c.pedidos())[0].status).toBe('cancelled');
  });

  it('dinheiro continua indo direto para o preparo com o aceite automático', async () => {
    const c = await iniciar({ asaas: true });
    await ateOResumo(c);
    await c.tocar(c.ultimoBotao());
    const [pedido] = await c.pedidos();
    expect(pedido.status).toBe('preparing');
    expect(pedido.awaitingPayment).toBeUndefined();
  });

  it('Pix só com a chave da loja não espera nem expira: quem confirma é a equipe', async () => {
    const c = await iniciar();
    await ateOResumo(c, dadosDeBalcao('pix'));
    await c.tocar(c.ultimoBotao());
    expect((await c.pedidos())[0].awaitingPayment).toBeUndefined();
    await c.pendentes.runPaymentSweep(Date.now() + 60 * MINUTO);
    expect((await c.pedidos())[0].status).not.toBe('cancelled');
  });
});
