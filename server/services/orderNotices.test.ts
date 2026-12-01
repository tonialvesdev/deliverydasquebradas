import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, StorefrontOrder, WhatsAppMessage } from '../../src/types';
import type { NoticeLog } from './orderNotices';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;
let chamadas: { url: string; body: any }[];
let resposta: (url: string, body: any) => { status?: number; json: unknown };

const loja = { id: 'b', userId: 'u', name: 'Pizzaria Bella' } as Business;
const pedido = (parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id: 'o1',
  publicToken: 'tok123',
  businessId: 'b',
  orderNumber: 2001,
  customerName: 'Ana Souza',
  customerPhone: '(21) 98888-1111',
  fulfillment: 'delivery',
  items: [],
  subtotal: 50,
  deliveryFee: 0,
  total: 50,
  payment: 'pix',
  status: 'preparing',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...parcial
});

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const whatsapp = await import('./whatsapp');
  // Conecta a loja pelo caminho oficial, com a Meta simulada.
  await whatsapp.completeEmbeddedSignup({
    businessId: 'b',
    code: 'codigo',
    phoneNumberId: '555',
    businessAccountId: '777'
  });
  chamadas.length = 0;
  return {
    ...repositorio,
    avisos: await import('./orderNotices'),
    efeitos: await import('./orderEffects'),
    pedidos: await import('../routes/storefront')
  };
}

async function ligar(
  c: Awaited<ReturnType<typeof carregar>>,
  passos: Record<string, Partial<{ enabled: boolean; templateName: string; templateParams: string[]; text: string }>>
) {
  await c.avisos.saveNoticeSettings('b', {
    steps: Object.fromEntries(Object.entries(passos).map(([id, config]) => [id, { enabled: true, ...config }]))
  });
}

/** Mensagem que o cliente mandou para a loja há `horas` horas (abre a janela de 24 h). */
const clienteEscreveu = (c: Awaited<ReturnType<typeof carregar>>, horas: number) =>
  c.writeCollection<WhatsAppMessage>('whatsapp-messages', [
    {
      id: 'm1',
      businessId: 'b',
      providerId: 'w1',
      direction: 'incoming',
      from: '5521988881111',
      to: 'business',
      text: 'oi',
      status: 'received',
      createdAt: new Date(Date.now() - horas * 3_600_000).toISOString()
    }
  ]);

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-avisos-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  chamadas = [];
  Object.assign(process.env, {
    META_APP_ID: 'app',
    META_APP_SECRET: 'segredo',
    WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID: 'cfg',
    WHATSAPP_VERIFY_TOKEN: 'v',
    WHATSAPP_GRAPH_VERSION: 'v23.0',
    WHATSAPP_TOKEN_ENCRYPTION_KEY: 'chave-de-teste',
    PUBLIC_APP_URL: 'https://loja.exemplo.com'
  });
  resposta = (url) =>
    url.includes('/messages')
      ? { json: { messages: [{ id: 'wamid.ENVIADA' }] } }
      : url.includes('oauth/access_token')
        ? { json: { access_token: 'token-da-loja' } }
        : url.includes('fields=')
          ? { json: { id: '555', display_phone_number: '+55 21 90000-0000', verified_name: 'Bella' } }
          : { json: {} };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      chamadas.push({ url, body });
      const { status = 200, json } = resposta(url, body);
      return new Response(JSON.stringify(json), { status });
    })
  );
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  vi.unstubAllGlobals();
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

const envios = () => chamadas.filter((chamada) => chamada.url.includes('/555/messages')).map((chamada) => chamada.body);

describe('avisos de status no WhatsApp', () => {
  it('dentro das 24 h manda texto livre com os dados do pedido e guarda na conversa', async () => {
    const c = await carregar();
    await ligar(c, { accepted: {} });
    await clienteEscreveu(c, 2);
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('sent');
    expect(envios()).toHaveLength(1);
    expect(envios()[0]).toMatchObject({ type: 'text', to: '5521988881111' });
    // Texto padrão atual: aceito, em produção, com o resumo do pedido e o link de acompanhamento.
    const corpo = envios()[0].text.body;
    expect(corpo).toContain('Olá, Ana! Seu pedido #2001 na Pizzaria Bella foi aceito e já está em produção.');
    expect(corpo).toContain('Nome: Ana');
    expect(corpo).toContain('Status: em produção');
    expect(corpo).toContain('Acompanhe: https://loja.exemplo.com/pedido/status/tok123');
    const enviadas = (await c.readCollection<WhatsAppMessage>('whatsapp-messages')).filter(
      (item) => item.direction === 'outgoing'
    );
    expect(enviadas).toHaveLength(1);
  });

  it('aceito leva a previsão; saída leva o primeiro nome do entregador', async () => {
    const c = await carregar();
    await ligar(c, { accepted: {}, out_for_delivery: {} });
    await clienteEscreveu(c, 2);
    await c.writeCollection('storefront-settings', [
      { id: 'b', businessId: 'b', estimatedDeliveryMinutes: 45, estimatedPickupMinutes: 20 }
    ]);
    await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting');
    expect(envios()[0].text.body).toContain('em produção. Previsão: cerca de 45 min.');
    await c.avisos.notifyOrderStatus(loja, pedido({ status: 'delivery', courierName: 'Leandro Silva' }), 'preparing');
    expect(envios()[1].text.body).toBe(
      'Boa notícia, Ana! Seu pedido #2001 saiu para entrega. Quem está levando: Leandro. Acompanhe: https://loja.exemplo.com/pedido/status/tok123'
    );
  });

  it('sem entregador, a frase some sem deixar buraco no texto', async () => {
    const c = await carregar();
    await ligar(c, { out_for_delivery: {} });
    await clienteEscreveu(c, 2);
    await c.avisos.notifyOrderStatus(loja, pedido({ status: 'delivery' }), 'preparing');
    expect(envios()[0].text.body).toBe(
      'Boa notícia, Ana! Seu pedido #2001 saiu para entrega. Acompanhe: https://loja.exemplo.com/pedido/status/tok123'
    );
  });

  it('entregador escolhido depois da saída: manda quem fará a entrega, uma vez por entregador', async () => {
    const c = await carregar();
    await ligar(c, { out_for_delivery: {} });
    await clienteEscreveu(c, 2);
    const saiu = pedido({ status: 'delivery' });
    await c.avisos.notifyOrderStatus(loja, saiu, 'preparing');
    const depois = {
      ...saiu,
      courierName: 'Leandro Silva',
      courierAssignedAt: new Date(Date.now() + 1000).toISOString()
    };
    expect(await c.avisos.notifyCourierAssigned(loja, depois)).toBe('sent');
    expect(envios()[1].text.body).toBe('Quem fará a entrega do seu pedido #2001 é o entregador Leandro. 🛵');
    expect(await c.avisos.notifyCourierAssigned(loja, depois)).toBe('duplicate');
    // Trocou o entregador: o cliente fica sabendo do novo.
    expect(await c.avisos.notifyCourierAssigned(loja, { ...depois, courierName: 'Marcos Lima' })).toBe('sent');
    expect(envios()[2].text.body).toBe('Quem fará a entrega do seu pedido #2001 é o entregador Marcos. 🛵');
    expect(envios()).toHaveLength(3);
    // Voltou para o primeiro (outra escolha, outro horário): o cliente fica sabendo de novo.
    const deVolta = { ...depois, courierAssignedAt: new Date(Date.now() + 5000).toISOString() };
    expect(await c.avisos.notifyCourierAssigned(loja, deVolta)).toBe('sent');
    expect(envios()[3].text.body).toBe('Quem fará a entrega do seu pedido #2001 é o entregador Leandro. 🛵');
    // "Mandar de novo" para o mesmo entregador mantém a escolha: não repete para o cliente.
    expect(await c.avisos.notifyCourierAssigned(loja, deVolta)).toBe('duplicate');
  });

  it('entregador escolhido ainda no preparo: o cliente já fica sabendo', async () => {
    const c = await carregar();
    await ligar(c, { out_for_delivery: {} });
    await clienteEscreveu(c, 2);
    const preparo = pedido({
      status: 'preparing',
      courierId: 'e1',
      courierName: 'Leandro',
      courierPhone: '21988887777',
      courierAssignedAt: new Date().toISOString()
    });
    expect(await c.avisos.notifyCourierAssigned(loja, preparo)).toBe('sent');
    // Com o contato do entregador, para o cliente combinar a entrega direto com ele.
    expect(envios()[0].text.body).toBe(
      'Quem fará a entrega do seu pedido #2001 é o entregador Leandro. 🛵\nContato do entregador: (21) 98888-7777'
    );
    expect(await c.avisos.notifyCourierAssigned(loja, { ...preparo, status: 'finished' })).toBe('no-step');
  });

  it('aviso de saída leva o nome e o contato do entregador', async () => {
    const { courierPhrase } = await import('../../src/utils/avisos');
    expect(courierPhrase('Vitória Souza', '5521988887777')).toBe(
      'Quem está levando: Vitória, contato (21) 98888-7777.'
    );
    expect(courierPhrase('Vitória', '')).toBe('Quem está levando: Vitória.');
    expect(courierPhrase(undefined, '21988887777')).toBe('');
  });

  it('entregador escolhido antes da saída não gera mensagem extra', async () => {
    const c = await carregar();
    await ligar(c, { out_for_delivery: {} });
    await clienteEscreveu(c, 2);
    const antes = pedido({
      status: 'delivery',
      courierName: 'Leandro',
      courierAssignedAt: new Date(Date.now() - 60_000).toISOString()
    });
    await c.avisos.notifyOrderStatus(loja, antes, 'preparing');
    expect(await c.avisos.notifyCourierAssigned(loja, antes)).toBe('unchanged');
    expect(envios()).toHaveLength(1);
  });

  it('fora das 24 h manda o modelo aprovado com os parâmetros na ordem configurada', async () => {
    const c = await carregar();
    await ligar(c, { accepted: { templateName: 'pedido_aceito', templateParams: ['cliente', 'pedido', 'loja'] } });
    await clienteEscreveu(c, 30);
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('sent');
    expect(envios()[0]).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5521988881111',
      type: 'template',
      template: {
        name: 'pedido_aceito',
        language: { code: 'pt_BR' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Ana' },
              { type: 'text', text: '2001' },
              { type: 'text', text: 'Pizzaria Bella' }
            ]
          }
        ]
      }
    });
  });

  it('se a Meta diz que a janela fechou (131047), tenta o modelo', async () => {
    const c = await carregar();
    await ligar(c, { accepted: { templateName: 'pedido_aceito', templateParams: ['pedido'] } });
    await clienteEscreveu(c, 1);
    resposta = (url, body) =>
      url.includes('/messages')
        ? body.type === 'text'
          ? { status: 400, json: { error: { message: 'Re-engagement message', code: 131047 } } }
          : { json: { messages: [{ id: 'wamid.2' }] } }
        : { json: {} };
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('sent');
    expect(envios().map((corpo) => corpo.type)).toEqual(['text', 'template']);
  });

  it('fora das 24 h e sem modelo, não envia e registra o motivo', async () => {
    const c = await carregar();
    await ligar(c, { accepted: {} });
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('skipped');
    expect(envios()).toHaveLength(0);
    const [registro] = await c.readCollection<NoticeLog>('status-notices');
    expect(registro).toMatchObject({ status: 'skipped', step: 'accepted' });
    expect(registro.error).toContain('24 horas');
  });

  it('não repete o aviso da mesma etapa e não avisa quando o status não mudou', async () => {
    const c = await carregar();
    await ligar(c, { accepted: {}, out_for_delivery: {} });
    await clienteEscreveu(c, 1);
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('sent');
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('duplicate');
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'preparing')).toBe('unchanged');
    expect(await c.avisos.notifyOrderStatus(loja, pedido({ status: 'delivery' }), 'preparing')).toBe('sent');
    // Voltou para preparo e saiu de novo: a etapa "saiu para entrega" já foi avisada.
    expect(await c.avisos.notifyOrderStatus(loja, pedido({ status: 'delivery' }), 'preparing')).toBe('duplicate');
    expect(envios()).toHaveLength(2);
  });

  it('respeita etapa desligada, telefone inválido, loja sem WhatsApp e retirada x entrega', async () => {
    const c = await carregar();
    await ligar(c, { ready_for_pickup: {}, accepted: { enabled: false } });
    await clienteEscreveu(c, 1);
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('disabled');
    // Pedido aguardando aceite agora tem a etapa "Pedido recebido" (desligada aqui); mesa continua sem aviso.
    expect(await c.avisos.notifyOrderStatus(loja, pedido({ status: 'waiting' }), undefined)).toBe('disabled');
    expect(
      await c.avisos.notifyOrderStatus(loja, pedido({ status: 'preparing', fulfillment: 'table' }), undefined)
    ).toBe('no-step');
    expect(
      await c.avisos.notifyOrderStatus(loja, pedido({ status: 'delivery', fulfillment: 'delivery' }), 'preparing')
    ).toBe('disabled');
    expect(
      await c.avisos.notifyOrderStatus(
        loja,
        pedido({ status: 'delivery', fulfillment: 'pickup', customerPhone: '123' }),
        'preparing'
      )
    ).toBe('no-phone');
    expect(
      await c.avisos.notifyOrderStatus(loja, pedido({ status: 'delivery', fulfillment: 'pickup' }), 'preparing')
    ).toBe('sent');
    expect(envios()[0].text.body).toContain('pronto para retirada');
    expect(
      await c.avisos.notifyOrderStatus(
        { ...loja, id: 'outra' },
        pedido({ businessId: 'outra', status: 'delivery', fulfillment: 'pickup' }),
        'preparing'
      )
    ).toBe('disabled');
  });

  it('falha da Meta fica registrada e não impede a mudança de status', async () => {
    const c = await carregar();
    await ligar(c, { accepted: {} });
    await clienteEscreveu(c, 1);
    await c.writeCollection<Business>('businesses', [loja]);
    await c.writeCollection<StorefrontOrder>('storefront-orders', [pedido({ status: 'waiting' })]);
    resposta = (url) =>
      url.includes('/messages')
        ? { status: 500, json: { error: { message: 'Erro interno da Meta', code: 2 } } }
        : { json: {} };
    const atualizado = await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    expect(atualizado?.status).toBe('preparing');
    await c.efeitos.settleOrderEffects();
    const [registro] = await c.readCollection<NoticeLog>('status-notices');
    expect(registro).toMatchObject({ status: 'failed', error: 'Erro interno da Meta' });
    // Uma falha não bloqueia a próxima tentativa daquela etapa.
    resposta = (url) => (url.includes('/messages') ? { json: { messages: [{ id: 'wamid.3' }] } } : { json: {} });
    expect(await c.avisos.notifyOrderStatus(loja, pedido(), 'waiting')).toBe('sent');
  });

  it('a mudança de etapa pelo painel dispara um aviso só, mesmo reenviando o status', async () => {
    const c = await carregar();
    await ligar(c, { accepted: {}, finished: {} });
    await clienteEscreveu(c, 1);
    await c.writeCollection<Business>('businesses', [loja]);
    await c.writeCollection<StorefrontOrder>('storefront-orders', [pedido({ status: 'waiting' })]);
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    await c.pedidos.changeOrderStatus(loja, 'o1', 'preparing');
    await c.efeitos.settleOrderEffects();
    expect(envios()).toHaveLength(1);
    await c.pedidos.changeOrderStatus(loja, 'o1', 'finished');
    await c.efeitos.settleOrderEffects();
    expect(envios()).toHaveLength(2);
    expect(envios()[1].text.body).toContain('Pedido entregue!');
  });
});

describe('configuração dos avisos', () => {
  it('começa tudo desligado e só aceita nome de modelo e parâmetros válidos', async () => {
    const { sanitizeNotices, defaultNotices } = await import('../../src/utils/avisos');
    const padrao = defaultNotices();
    expect(Object.values(padrao.steps).every((passo) => !passo.enabled)).toBe(true);
    const salvo = sanitizeNotices({
      steps: {
        accepted: {
          enabled: true,
          templateName: 'Pedido Aceito!',
          templateLanguage: 'pt_BR',
          templateParams: ['cliente', 'hack', 'pedido']
        },
        finished: { templateName: 'pedido_ok', templateLanguage: 'portugues' }
      }
    });
    expect(salvo.steps.accepted).toMatchObject({
      enabled: true,
      templateName: '',
      templateParams: ['cliente', 'pedido']
    });
    expect(salvo.steps.finished).toMatchObject({ templateName: 'pedido_ok', templateLanguage: 'pt_BR' });
  });

  it('texto padrão antigo nunca editado ganha o padrão novo; texto editado fica como está', async () => {
    const { sanitizeNotices } = await import('../../src/utils/avisos');
    const salvo = sanitizeNotices({
      steps: {
        out_for_delivery: { text: 'Boa notícia, {cliente}! Seu pedido #{pedido} saiu para entrega. Acompanhe: {link}' },
        accepted: { text: 'Pedido #{pedido} aceito!' }
      }
    });
    expect(salvo.steps.out_for_delivery.text).toContain('{entregador}');
    expect(salvo.steps.accepted.text).toBe('Pedido #{pedido} aceito!');
  });
});
