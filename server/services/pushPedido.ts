import { AVISO_DO_PREDIO } from '../../src/config/entregaNaPorta';
import { randomUUID } from 'node:crypto';
import webpush from 'web-push';
import type { StorefrontOrder, StorefrontOrderStatus } from '../../src/types';
import { customerOrderNumber } from '../../src/utils/avisos';
import { findOne, mutateCollection, readCollectionBy } from '../database/repository';
import { reportServerError } from './errorReports';
import { decryptSecret, encryptSecret } from './payments/secrets';

/**
 * Notificação no celular do cliente (Web Push), sem depender do WhatsApp: na página de acompanhamento, o cliente
 * toca em "Avisar no celular" e o navegador entrega um aviso a cada etapa do pedido, mesmo com a página fechada.
 *
 * As chaves VAPID vêm de VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY ou são geradas uma vez e guardadas no banco
 * (a privada criptografada). As inscrições ficam ligadas ao pedido e são apagadas quando ele termina.
 */

type VapidRecord = { id: string; publicKey: string; privateKeyEncrypted: string; createdAt: string };
export type PushSubscriptionRecord = {
  id: string;
  orderId: string;
  businessId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
};

const KEYS = 'push-keys';
const SUBSCRIPTIONS = 'push-subscriptions';
/** No máximo 5 aparelhos por pedido (contra abuso da página pública). */
const MAX_PER_ORDER = 5;

let cached: { publicKey: string; privateKey: string } | null = null;

/** Chaves do servidor para o Web Push (geradas na primeira vez, se não vierem do ambiente). */
export async function vapidKeys() {
  if (cached) return cached;
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) return (cached = { publicKey: envPublic, privateKey: envPrivate });
  const saved = await findOne<VapidRecord>(KEYS, 'vapid');
  const savedPrivate = decryptSecret(saved?.privateKeyEncrypted);
  if (saved && savedPrivate) return (cached = { publicKey: saved.publicKey, privateKey: savedPrivate });
  const generated = webpush.generateVAPIDKeys();
  // Dois processos ao mesmo tempo: fica a primeira chave gravada.
  const stored = await mutateCollection<VapidRecord, VapidRecord>(KEYS, (items) => {
    const existing = items.find((item) => item.id === 'vapid' && decryptSecret(item.privateKeyEncrypted));
    if (existing) return { items, result: existing };
    const record: VapidRecord = {
      id: 'vapid',
      publicKey: generated.publicKey,
      privateKeyEncrypted: encryptSecret(generated.privateKey)!,
      createdAt: new Date().toISOString()
    };
    return { items: [...items.filter((item) => item.id !== 'vapid'), record], result: record };
  });
  return (cached = { publicKey: stored!.publicKey, privateKey: decryptSecret(stored!.privateKeyEncrypted) });
}

/** Só aceita inscrições de serviços de push conhecidos (o servidor faz a chamada: nada de endereço qualquer). */
const PUSH_HOSTS = [
  /\.googleapis\.com$/,
  /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /^updates\.push\.services\.mozilla\.com$/
];

export function validSubscription(value: unknown): Pick<PushSubscriptionRecord, 'endpoint' | 'keys'> | null {
  const input = (value && typeof value === 'object' ? value : {}) as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (typeof input.endpoint !== 'string' || input.endpoint.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(input.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  const p256dh = input.keys?.p256dh;
  const auth = input.keys?.auth;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint: input.endpoint, keys: { p256dh, auth } };
}

/** Liga o aviso no celular para este pedido. */
export async function subscribeOrder(
  order: StorefrontOrder,
  subscription: Pick<PushSubscriptionRecord, 'endpoint' | 'keys'>
) {
  return mutateCollection<PushSubscriptionRecord, boolean>(SUBSCRIPTIONS, (items) => {
    const others = items.filter((item) => !(item.orderId === order.id && item.endpoint === subscription.endpoint));
    if (others.filter((item) => item.orderId === order.id).length >= MAX_PER_ORDER) return { items, result: false };
    return {
      items: [
        ...others,
        {
          id: randomUUID(),
          orderId: order.id,
          businessId: order.businessId,
          ...subscription,
          createdAt: new Date().toISOString()
        }
      ],
      result: true
    };
  });
}

export async function unsubscribeOrder(order: StorefrontOrder, endpoint: string) {
  await mutateCollection<PushSubscriptionRecord, true>(SUBSCRIPTIONS, (items) => {
    const next = items.filter((item) => !(item.orderId === order.id && item.endpoint === endpoint));
    return next.length === items.length ? null : { items: next, result: true };
  });
}

/** Texto do aviso de cada etapa (o mesmo tom dos avisos do WhatsApp). */
export function pushMessage(order: StorefrontOrder, storeName: string) {
  const number = customerOrderNumber(order);
  const title = `Pedido #${number} · ${storeName}`;
  const body =
    order.status === 'preparing'
      ? 'Seu pedido foi aceito e já está em produção. 🍳'
      : order.status === 'ready'
        ? order.fulfillment === 'delivery'
          ? 'Seu pedido está pronto e logo sai para entrega.'
          : 'Está pronto para retirada. Pode vir buscar!'
        : order.status === 'delivery'
          ? order.fulfillment === 'delivery'
            ? `Saiu para entrega! ${order.courierName ? `Quem está levando: ${order.courierName.split(' ')[0]}. ` : ''}${AVISO_DO_PREDIO}`
            : 'Está pronto para retirada. Pode vir buscar!'
          : order.status === 'finished'
            ? order.fulfillment === 'delivery'
              ? 'Pedido entregue! ✅ Obrigado pela preferência.'
              : 'Retirada feita! ✅ Obrigado pela preferência.'
            : order.status === 'cancelled'
              ? 'Seu pedido foi cancelado. Toque para ver os detalhes.'
              : '';
  return body ? { title, body } : null;
}

/** Manda o aviso da nova etapa para os aparelhos inscritos no pedido. Nunca atrapalha a mudança de status. */
export async function sendOrderPush(
  order: StorefrontOrder,
  previousStatus: StorefrontOrderStatus | undefined,
  storeName: string
) {
  if (!previousStatus || previousStatus === order.status) return 0;
  const message = pushMessage(order, storeName);
  const subscriptions = (
    await readCollectionBy<PushSubscriptionRecord>(SUBSCRIPTIONS, 'businessId', order.businessId)
  ).filter((item) => item.orderId === order.id);
  if (!message || !subscriptions.length) return 0;
  const keys = await vapidKeys();
  const payload = JSON.stringify({
    ...message,
    // Caminho do próprio site: o aviso abre a página de acompanhamento no mesmo endereço em que foi ligado.
    url: `/pedido/status/${order.publicToken}`,
    tag: `pedido-${order.id}`
  });
  const gone: string[] = [];
  let sent = 0;
  for (const subscription of subscriptions) {
    try {
      await webpush.sendNotification({ endpoint: subscription.endpoint, keys: subscription.keys }, payload, {
        vapidDetails: {
          // Contato do remetente exigido pelos serviços de push: o endereço público do sistema.
          subject:
            process.env.VAPID_SUBJECT?.trim() ||
            process.env.PUBLIC_APP_URL?.trim() ||
            'https://deliverydasquebradas.maispedidoai.tech',
          ...keys
        },
        TTL: 6 * 3_600,
        urgency: 'high',
        timeout: 10_000
      });
      sent += 1;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // Inscrição vencida ou cancelada no aparelho: sai da lista.
      if (status === 404 || status === 410) gone.push(subscription.id);
      else void reportServerError(error, `aviso no celular do pedido ${order.orderNumber}`);
    }
  }
  // Pedido terminou (entregue ou cancelado): as inscrições dele não servem mais.
  const finished = order.status === 'finished' || order.status === 'cancelled';
  if (gone.length || finished)
    await mutateCollection<PushSubscriptionRecord, true>(SUBSCRIPTIONS, (items) => ({
      items: items.filter((item) => !gone.includes(item.id) && !(finished && item.orderId === order.id)),
      result: true
    }));
  return sent;
}
