import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StorefrontOrder } from '../../src/types';

/** Aviso no celular do cliente (Web Push): o envio é simulado; o resto é o código de verdade. */
const enviados: { endpoint: string; payload: string }[] = [];
let respostaDoServico: number | null = null;
vi.mock('web-push', () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: 'chave-publica', privateKey: 'chave-privada' }),
    sendNotification: async (subscription: { endpoint: string }, payload: string) => {
      if (respostaDoServico) throw Object.assign(new Error('falhou'), { statusCode: respostaDoServico });
      enviados.push({ endpoint: subscription.endpoint, payload });
    }
  }
}));

const ambiente = { ...process.env };
let pasta: string;
let fechar: (() => Promise<void>) | undefined;
beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-push-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  delete process.env.DATABASE_URL;
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  enviados.length = 0;
  respostaDoServico = null;
});
afterEach(async () => {
  await fechar?.();
  process.env = { ...ambiente };
  rmSync(pasta, { recursive: true, force: true });
});

async function modulo() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return import('./pushPedido');
}

const pedido = (status: StorefrontOrder['status'], extra: Partial<StorefrontOrder> = {}) =>
  ({
    id: 'p1',
    businessId: 'b1',
    orderNumber: 57,
    ticketNumber: 12,
    publicToken: 'tok',
    fulfillment: 'delivery',
    status,
    ...extra
  }) as StorefrontOrder;
const inscricao = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: 'chave', auth: 'segredo' }
};

describe('aviso no celular', () => {
  it('só aceita inscrições de serviços de push conhecidos', async () => {
    const { validSubscription } = await modulo();
    expect(validSubscription(inscricao)).toEqual(inscricao);
    expect(validSubscription({ ...inscricao, endpoint: 'https://meu-servidor.com/x' })).toBeNull();
    expect(validSubscription({ ...inscricao, endpoint: 'http://fcm.googleapis.com/x' })).toBeNull();
    expect(validSubscription({ endpoint: inscricao.endpoint })).toBeNull();
  });

  it('texto de cada etapa com o número da comanda', async () => {
    const { pushMessage } = await modulo();
    expect(pushMessage(pedido('preparing'), 'Pizzaria')).toEqual({
      title: 'Pedido #12 · Pizzaria',
      body: 'Seu pedido foi aceito e já está em produção. 🍳'
    });
    expect(pushMessage(pedido('delivery', { courierName: 'Leandro Silva' }), 'P')?.body).toBe(
      'Saiu para entrega! Quem está levando: Leandro. Caso a entrega seja em apartamento ou prédios. O entregador não tem obrigação de subir em apartamentos ou prédios.'
    );
    expect(pushMessage(pedido('finished', { fulfillment: 'pickup' }), 'P')?.body).toContain('Retirada feita');
    expect(pushMessage(pedido('waiting'), 'P')).toBeNull();
  });

  it('manda na mudança de etapa, não repete na mesma etapa e limpa quando o pedido termina', async () => {
    const { subscribeOrder, sendOrderPush, vapidKeys } = await modulo();
    expect((await vapidKeys()).publicKey).toBe('chave-publica');
    await subscribeOrder(pedido('waiting'), inscricao);
    expect(await sendOrderPush(pedido('preparing'), 'preparing', 'P')).toBe(0);
    expect(await sendOrderPush(pedido('preparing'), 'waiting', 'P')).toBe(1);
    expect(JSON.parse(enviados[0].payload)).toMatchObject({ url: '/pedido/status/tok', title: 'Pedido #12 · P' });
    expect(await sendOrderPush(pedido('finished'), 'delivery', 'P')).toBe(1);
    // Terminou: a inscrição saiu, não manda mais nada.
    expect(await sendOrderPush(pedido('cancelled'), 'finished', 'P')).toBe(0);
  });

  it('inscrição cancelada no aparelho (410) sai da lista', async () => {
    const { subscribeOrder, sendOrderPush } = await modulo();
    await subscribeOrder(pedido('waiting'), inscricao);
    respostaDoServico = 410;
    expect(await sendOrderPush(pedido('preparing'), 'waiting', 'P')).toBe(0);
    respostaDoServico = null;
    expect(await sendOrderPush(pedido('delivery'), 'preparing', 'P')).toBe(0);
  });
});
