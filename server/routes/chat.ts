import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { StorefrontOrder } from '../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { hasPermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { textoDaMensagem, resumoDasConversas, type MensagemChat } from '../../src/utils/chatPedido';

/**
 * Chat do pedido: a loja conversa com o cliente que está fazendo o pedido (no lugar do WhatsApp). O cliente fala
 * pela tela de acompanhamento (o link do pedido é a senha dele); a loja, pelo módulo Chat do painel.
 */
const router = Router();
const COLECAO = 'order-chat';

async function pedidoPeloToken(token: string) {
  if (!/^[a-z0-9]{16,64}$/i.test(token)) return undefined;
  return (await readCollection<StorefrontOrder>('storefront-orders')).find((order) => order.publicToken === token);
}

async function mensagensDoPedido(businessId: string, orderId: string) {
  return (await readCollectionBy<MensagemChat>(COLECAO, 'businessId', businessId))
    .filter((mensagem) => mensagem.orderId === orderId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Marca como lidas as mensagens do outro lado. */
async function marcarLidas(businessId: string, orderId: string, de: MensagemChat['from']) {
  const agora = new Date().toISOString();
  await mutateCollection<MensagemChat, number>(COLECAO, (items) => {
    let mudou = 0;
    const next = items.map((item) =>
      item.businessId === businessId && item.orderId === orderId && item.from === de && !item.readAt
        ? (mudou++, { ...item, readAt: agora })
        : item
    );
    return mudou ? { items: next, result: mudou } : null;
  });
}

async function gravar(order: StorefrontOrder, from: MensagemChat['from'], text: string) {
  const mensagem: MensagemChat = {
    id: randomUUID(),
    businessId: order.businessId,
    orderId: order.id,
    from,
    text,
    createdAt: new Date().toISOString()
  };
  await mutateCollection<MensagemChat, MensagemChat>(COLECAO, (items) => ({ items: [...items, mensagem], result: mensagem }));
  return mensagem;
}

const limite = new Map<string, number[]>();
/** No máximo 20 mensagens por minuto por pedido e IP (o link do pedido é público). */
function dentroDoLimite(chave: string) {
  const agora = Date.now();
  const recentes = (limite.get(chave) ?? []).filter((at) => agora - at < 60_000);
  if (recentes.length >= 20) return false;
  limite.set(chave, [...recentes, agora]);
  if (limite.size > 5000) limite.clear();
  return true;
}

/* ---------- cliente (tela de acompanhamento) ---------- */

router.get(
  '/pedido/:token',
  wrap(async (req, res) => {
    const order = await pedidoPeloToken(String(req.params.token));
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    const mensagens = await mensagensDoPedido(order.businessId, order.id);
    if (mensagens.some((mensagem) => mensagem.from === 'loja' && !mensagem.readAt))
      await marcarLidas(order.businessId, order.id, 'loja');
    res.set('Cache-Control', 'no-store');
    res.json({ mensagens, aberto: order.status !== 'cancelled' });
  })
);

router.post(
  '/pedido/:token',
  wrap(async (req, res) => {
    const token = String(req.params.token);
    if (!dentroDoLimite(`${req.ip}:${token}`))
      return res.status(429).json({ message: 'Muitas mensagens seguidas. Aguarde um minuto.' });
    const order = await pedidoPeloToken(token);
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    if (order.status === 'cancelled') return res.status(409).json({ message: 'Este pedido foi cancelado.' });
    const texto = textoDaMensagem(req.body?.text);
    if (!texto) return res.status(400).json({ message: 'Escreva a mensagem.' });
    res.status(201).json(await gravar(order, 'cliente', texto));
  })
);

/* ---------- loja (módulo Chat do painel) ---------- */

router.get(
  '/conversas',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'orders')))
      return res.status(403).json({ message: 'Seu usuário não vê os pedidos.', code: 'permission_required' });
    const [mensagens, pedidos] = await Promise.all([
      readCollectionBy<MensagemChat>(COLECAO, 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ conversas: resumoDasConversas(pedidos, mensagens) });
  })
);

router.get(
  '/:orderId',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const order = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).find(
      (item) => item.id === req.params.orderId
    );
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    const mensagens = await mensagensDoPedido(business.id, order.id);
    if (mensagens.some((mensagem) => mensagem.from === 'cliente' && !mensagem.readAt))
      await marcarLidas(business.id, order.id, 'cliente');
    res.set('Cache-Control', 'no-store');
    res.json({ mensagens });
  })
);

router.post(
  '/:orderId',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'orders')))
      return res.status(403).json({ message: 'Seu usuário não pode responder clientes.', code: 'permission_required' });
    const order = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)).find(
      (item) => item.id === req.params.orderId
    );
    if (!order) return res.status(404).json({ message: 'Pedido não encontrado.' });
    const texto = textoDaMensagem(req.body?.text);
    if (!texto) return res.status(400).json({ message: 'Escreva a mensagem.' });
    res.status(201).json(await gravar(order, 'loja', texto));
  })
);

export default router;
