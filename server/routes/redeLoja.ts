import { Router } from 'express';
import type { StorefrontDelivery, StorefrontOrder } from '../../src/types';
import { kmPelasRuas, NOME_ETAPA } from '../../src/utils/despachoRede';
import { findOne, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import {
  cancelarChamada,
  chamadaAutomaticaLigada,
  chamadaDoPedido,
  chamarEntregador,
  chamarSozinho,
  mudarChamadaAutomatica,
  processarPrazos,
  quantosDisponiveis,
  type Chamada
} from '../services/despachoRede';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';

/** Gestor de pedidos: chamar um entregador da rede para um pedido, acompanhar a busca e desistir. */
const router = Router();
router.use(requireAuth, requirePermission('orders'));

function paraLoja(chamada: Chamada | undefined, pedido: StorefrontOrder) {
  if (!chamada) return { situacao: 'nenhuma' as const };
  const ultima = chamada.ofertas[chamada.ofertas.length - 1];
  return {
    situacao: chamada.situacao,
    tentativas: chamada.ofertas.length,
    expiraEm: chamada.situacao === 'procurando' ? ultima?.expiraEm : undefined,
    entregador:
      chamada.entregadorId && (chamada.situacao === 'aceita' || chamada.situacao === 'entregue')
        ? { nome: pedido.courierName ?? 'Entregador', etapa: chamada.etapa ? NOME_ETAPA[chamada.etapa] : '' }
        : undefined,
    repasse: chamada.repasseCentavos / 100,
    motivo: chamada.motivo
  };
}

router.get(
  '/pedidos/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const pedido = await findOne<StorefrontOrder>('storefront-orders', String(req.params.id));
    if (!pedido || pedido.businessId !== business.id)
      return res.status(404).json({ message: 'Pedido não encontrado.' });
    await processarPrazos();
    const chamada = await chamadaDoPedido(pedido.id);
    const resposta: Record<string, unknown> = paraLoja(chamada, pedido);
    // Antes de chamar (ou depois de não achar ninguém): quantos estão disponíveis agora.
    if (!chamada || chamada.situacao === 'sem_entregador' || chamada.situacao === 'cancelada') {
      const delivery = (
        await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id)
      )[0];
      const centro = delivery?.address?.center;
      if (centro) {
        const loja = { latitude: centro[0], longitude: centro[1] };
        const cliente =
          pedido.address?.latitude !== undefined && pedido.address?.longitude !== undefined
            ? { latitude: pedido.address.latitude, longitude: pedido.address.longitude }
            : undefined;
        resposta.disponiveis = await quantosDisponiveis(loja, cliente ? kmPelasRuas(loja, cliente) : 3);
      }
    }
    res.json(resposta);
  })
);

/** Chamar sozinho quando o pedido entra em preparo: ligado ou desligado para a loja. */
router.get(
  '/automatico',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json({ automatico: await chamadaAutomaticaLigada(business.id) });
  })
);
router.put(
  '/automatico',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const automatico = req.body?.automatico === true;
    await mudarChamadaAutomatica(business.id, automatico);
    if (automatico) void chamarSozinho(business.id).catch(() => undefined);
    res.json({ automatico });
  })
);

router.post(
  '/pedidos/:id/chamar',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const resultado = await chamarEntregador(business, String(req.params.id));
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    const pedido = await findOne<StorefrontOrder>('storefront-orders', String(req.params.id));
    res.json(paraLoja(resultado.chamada, pedido!));
  })
);

router.delete(
  '/pedidos/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const resultado = await cancelarChamada(business.id, String(req.params.id));
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json({ ok: true });
  })
);

export default router;
