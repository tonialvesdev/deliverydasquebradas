import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AbandonedCheckout, Business, Coupon, StorefrontOrder, User, WhatsAppMessage } from '../../src/types';
import type { AutomationSenders } from './automations';

vi.setConfig({ testTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;

// Segunda, 9 de novembro de 2026, 15h em São Paulo.
const agora = new Date('2026-11-09T15:00:00-03:00');
const atras = (horas: number) => new Date(agora.getTime() - horas * 3_600_000).toISOString();
const loja = { id: 'b1', userId: 'dono', name: 'Pizzaria Bella' } as Business;
const dono = {
  id: 'dono',
  name: 'Marina',
  email: 'marina@exemplo.com',
  businessId: 'b1',
  createdAt: '',
  password: 'x'
} as User;

let n = 0;
const pedido = (parcial: Partial<StorefrontOrder>): StorefrontOrder =>
  ({
    id: `o${++n}`,
    publicToken: `t${n}`,
    businessId: 'b1',
    orderNumber: 2000 + n,
    customerName: 'Ana Souza',
    customerPhone: '21988887777',
    fulfillment: 'pickup',
    items: [{ productId: 'p', name: 'Pizza', quantity: 1, unitPrice: 40, total: 40 }],
    subtotal: 40,
    deliveryFee: 0,
    total: 40,
    payment: 'pix',
    status: 'finished',
    createdAt: atras(24),
    updatedAt: atras(24),
    ...parcial
  }) as StorefrontOrder;

/** Envios falsos: guardam o que teria saído. */
function falsos(emailPronto = true) {
  const enviados: { tipo: string; para: string; conteudo: string }[] = [];
  const senders: AutomationSenders = {
    text: async (_loja, para, texto) => {
      enviados.push({ tipo: 'texto', para, conteudo: texto });
      return `wamid.${enviados.length}`;
    },
    template: async (_loja, para, modelo) => {
      enviados.push({ tipo: 'modelo', para, conteudo: `${modelo.name}(${modelo.parameters.join('|')})` });
      return `wamid.${enviados.length}`;
    },
    email: async (mensagem) => {
      enviados.push({ tipo: 'email', para: mensagem.to, conteudo: mensagem.text });
    },
    emailReady: () => emailPronto
  };
  return { enviados, senders };
}

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection<User>('users', [dono]);
  // Conexão do WhatsApp só precisa existir: os envios são falsos.
  await repositorio.writeCollection('whatsapp-connections', [{ id: 'w1', businessId: 'b1', phoneNumberId: '123' }]);
  const automacoes = await import('./automations');
  const ligar = (kinds: Record<string, Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
    automacoes.saveAutomationSettings('b1', { ...extra, kinds }, 'https://app.exemplo.com');
  return { ...repositorio, ...automacoes, ligar };
}

beforeEach(() => {
  // O relógio do teste fica parado em `agora`: o envio grava a hora em que terminou com `new Date()`,
  // e a atribuição de pedidos compara essa hora com a do pedido. Com o relógio real, o teste só
  // passava enquanto a data de hoje fosse anterior a `agora`. Só o Date é trocado; os temporizadores não.
  vi.setSystemTime(agora);
  pasta = mkdtempSync(join(tmpdir(), 'mp-automacoes-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  delete process.env.PUBLIC_APP_URL;
  delete process.env.VITE_PUBLIC_APP_URL;
});
afterEach(() => {
  vi.useRealTimers();
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

const carrinho: AbandonedCheckout = {
  id: 'c1',
  businessId: 'b1',
  checkoutId: 'nav-1',
  customerName: 'Bruno Lima',
  customerPhone: '21977776666',
  items: [{ productId: 'p', name: 'Pizza', quantity: 1, unitPrice: 40 }],
  subtotal: 40,
  fulfillment: 'delivery',
  status: 'open',
  createdAt: atras(2),
  updatedAt: atras(2)
};

describe('automações: envio', () => {
  it('carrinho abandonado: sem modelo fora das 24 h é pulado; com modelo sai uma vez só', async () => {
    const c = await iniciar();
    await c.writeCollection<AbandonedCheckout>('abandoned-checkouts', [carrinho]);
    await c.ligar({ abandoned_cart: { enabled: true } });
    const { enviados, senders } = falsos();
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(0);
    const [pulado] = await c.automationLog('b1');
    expect(pulado).toMatchObject({ kind: 'abandoned_cart', status: 'skipped' });
    expect(pulado.error).toMatch(/24 horas/);

    // No dia seguinte o mesmo carrinho (ainda dentro de um dia) não volta: "pulado" é definitivo para aquele envio.
    await c.ligar({ abandoned_cart: { enabled: true, templateName: 'carrinho', templateParams: ['cliente', 'link'] } });
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(0);
    expect(enviados).toHaveLength(0);

    // Carrinho novo (outro dia): sai pelo modelo, com o link que reabre o carrinho.
    await c.writeCollection<AbandonedCheckout>('abandoned-checkouts', [
      { ...carrinho, id: 'c2', checkoutId: 'nav-2', updatedAt: atras(1) }
    ]);
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(1);
    expect(enviados[0]).toEqual({
      tipo: 'modelo',
      para: '5521977776666',
      conteudo: 'carrinho(Bruno|https://app.exemplo.com/pedido/pizzaria-bella-b1?carrinho=nav-2)'
    });
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(0);
  });

  it('dentro das 24 h vai como texto; fora do horário da loja, nada sai', async () => {
    const c = await iniciar();
    await c.writeCollection<AbandonedCheckout>('abandoned-checkouts', [carrinho]);
    await c.writeCollection<WhatsAppMessage>('whatsapp-messages', [
      {
        id: 'm1',
        businessId: 'b1',
        providerId: 'x',
        direction: 'incoming',
        from: '5521977776666',
        to: 'loja',
        text: 'oi',
        status: 'received',
        createdAt: atras(3)
      }
    ]);
    await c.ligar({ abandoned_cart: { enabled: true } });
    const { enviados, senders } = falsos();
    expect(await c.runAutomationsFor('b1', new Date('2026-11-09T22:30:00-03:00'), senders)).toBe(0);
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(1);
    expect(enviados[0].tipo).toBe('texto');
    expect(enviados[0].conteudo).toBe(
      'Oi, Bruno! Vimos que seu pedido na Pizzaria Bella ficou pela metade. Ele está guardado aqui: https://app.exemplo.com/pedido/pizzaria-bella-b1?carrinho=nav-1'
    );
  });
});

describe('automações: consentimento, limite e resultado', () => {
  const dentroDaJanela = (telefone: string): WhatsAppMessage => ({
    id: `m-${telefone}`,
    businessId: 'b1',
    providerId: `x-${telefone}`,
    direction: 'incoming',
    from: `55${telefone}`,
    to: 'loja',
    text: 'oi',
    status: 'received',
    createdAt: atras(1)
  });

  it('oferta só com consentimento, com cupom pessoal, e no máximo uma por semana', async () => {
    const c = await iniciar();
    const semConsentimento = pedido({ customerPhone: '21911111111', createdAt: atras(35 * 24) });
    const comConsentimento = pedido({
      customerPhone: '21922222222',
      customerName: 'Carla Dias',
      createdAt: atras(35 * 24),
      marketingOptIn: true,
      cashbackEarned: 5,
      cashbackEarnedAt: atras(35 * 24),
      cashbackExpiresAt: new Date(agora.getTime() + 86_400_000).toISOString()
    });
    await c.writeCollection<StorefrontOrder>('storefront-orders', [semConsentimento, comConsentimento]);
    await c.writeCollection<WhatsAppMessage>('whatsapp-messages', [
      dentroDaJanela('21911111111'),
      dentroDaJanela('21922222222')
    ]);
    await c.ligar({ reactivation: { enabled: true }, cashback_expiring: { enabled: true } });
    const { enviados, senders } = falsos();

    // Carla está nas duas automações de oferta, mas o limite é uma por semana.
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(1);
    expect(enviados).toHaveLength(1);
    expect(enviados[0].para).toBe('5521922222222');
    const cupom = (await c.readCollection<Coupon>('coupons'))[0];
    expect(cupom).toMatchObject({ kind: 'percent', value: 10, maxUses: 1, onePerCustomer: true, active: true });
    expect(cupom.code).toMatch(/^VOLTA[0-9A-F]{5}$/);
    expect(enviados[0].conteudo).toContain(`cupom ${cupom.code}`);
    expect(enviados[0].conteudo).toContain('10% de desconto');

    // Carla pede com o cupom: conta como resultado da automação.
    await c.attributeOrder(
      pedido({ customerPhone: '(21) 92222-2222', createdAt: agora.toISOString(), total: 72, couponCode: cupom.code })
    );
    const resultado = await c.automationStats('b1', 30, agora.getTime());
    expect(resultado.reactivation).toMatchObject({ sent: 1, orders: 1, revenue: 72 });
  });

  it('quem respondeu SAIR não recebe nada, até marcar de novo "quero receber ofertas"', async () => {
    const c = await iniciar();
    const antigo = pedido({ customerPhone: '21922222222', createdAt: atras(35 * 24), marketingOptIn: true });
    await c.writeCollection<StorefrontOrder>('storefront-orders', [antigo]);
    await c.writeCollection<WhatsAppMessage>('whatsapp-messages', [dentroDaJanela('21922222222')]);
    await c.writeCollection<AbandonedCheckout>('abandoned-checkouts', [{ ...carrinho, customerPhone: '21922222222' }]);
    await c.recordOptOut('b1', '5521922222222', new Date(atras(10 * 24)));
    await c.ligar({ reactivation: { enabled: true }, abandoned_cart: { enabled: true } });
    const { enviados, senders } = falsos();
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(0);
    expect(enviados).toHaveLength(0);

    // Prova do outro lado: depois do SAIR, um pedido com "quero receber ofertas" libera de novo (aqui, o carrinho).
    await c.writeCollection<StorefrontOrder>('storefront-orders', [
      antigo,
      pedido({ customerPhone: '21922222222', createdAt: atras(5 * 24), marketingOptIn: true })
    ]);
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(1);
    expect(enviados[0].para).toBe('5521922222222');
  });
});

describe('automações: avisos para o dono', () => {
  it('nota ruim avisa o dono por e-mail na hora; nota boa não', async () => {
    const c = await iniciar();
    await c.ligar({ bad_review_alert: { enabled: true } });
    const { enviados, senders } = falsos();
    const ruim = pedido({ review: { rating: 2, comment: 'Chegou fria.', createdAt: atras(0) } });
    expect(await c.notifyBadReview(ruim, agora, senders)).toBe(true);
    expect(await c.notifyBadReview(ruim, agora, senders)).toBe(false);
    expect(await c.notifyBadReview(pedido({ review: { rating: 5, createdAt: atras(0) } }), agora, senders)).toBe(false);
    expect(enviados).toEqual([
      {
        tipo: 'email',
        para: 'marina@exemplo.com',
        conteudo: `Atenção: Ana Souza avaliou o pedido #${ruim.orderNumber} com nota 2/5. Comentário: Chegou fria.`
      }
    ]);
  });

  it('resumo do dia: uma vez por dia, depois do horário escolhido', async () => {
    const c = await iniciar();
    await c.writeCollection<StorefrontOrder>('storefront-orders', [
      pedido({ createdAt: atras(3), total: 50 }),
      pedido({ createdAt: atras(2), total: 30 })
    ]);
    await c.ligar({ daily_summary: { enabled: true, time: '14:00' } }, { ownerEmail: 'gerente@exemplo.com' });
    const { enviados, senders } = falsos();
    expect(await c.runAutomationsFor('b1', new Date('2026-11-09T13:00:00-03:00'), senders)).toBe(0);
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(1);
    expect(await c.runAutomationsFor('b1', agora, senders)).toBe(0);
    expect(enviados[0].para).toBe('gerente@exemplo.com');
    expect(enviados[0].conteudo).toMatch(/^Resumo de hoje na Pizzaria Bella: 2 pedidos · R\$\s80,00 vendidos/);
  });

  it('sem e-mail no servidor e sem WhatsApp do dono, o aviso fica registrado como não enviado', async () => {
    const c = await iniciar();
    await c.ligar({ bad_review_alert: { enabled: true } });
    const { enviados, senders } = falsos(false);
    expect(await c.notifyBadReview(pedido({ review: { rating: 1, createdAt: atras(0) } }), agora, senders)).toBe(false);
    expect(enviados).toHaveLength(0);
    expect((await c.automationLog('b1'))[0]).toMatchObject({ status: 'skipped' });
  });
});
