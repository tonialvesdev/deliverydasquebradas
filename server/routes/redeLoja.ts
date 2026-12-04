import { Router } from 'express';
import type { StorefrontDelivery, StorefrontOrder } from '../../src/types';
import { kmPelasRuas, NOME_ETAPA } from '../../src/utils/despachoRede';
import { findOne, readCollection, readCollectionBy } from '../database/repository';
import type { PresencaRede } from '../../src/utils/despachoRede';
import { todosEntregadores } from '../services/redeEntregadores';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import {
  cancelarChamada,
  COLECAO_CHAMADAS,
  COLECAO_PRESENCA,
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

/** Velocidade média na cidade (km/h) por veículo, para o "chega em X min" do monitor. */
const VELOCIDADE = { moto: 22, carro: 18, bike: 12, pe: 5 } as const;
/** Sem posição nova há mais que isso: o monitor avisa "sem sinal". */
export const MINUTOS_SEM_SINAL = 5;

/**
 * Monitor de entregadores: quem da rede está com pedidos desta loja agora. "Chegando" (indo à loja ou já nela)
 * com a distância até a loja; "na rua" (retirou) com a distância até o cliente. Distância em linha reta corrigida
 * pelas ruas e tempo pela velocidade média do veículo: é estimativa, não rota.
 */
router.get(
  '/monitor',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [chamadas, presencas, entregadores] = await Promise.all([
      readCollection<Chamada>(COLECAO_CHAMADAS),
      readCollection<PresencaRede>(COLECAO_PRESENCA),
      todosEntregadores()
    ]);
    const agora = Date.now();
    const ativas = chamadas.filter(
      (chamada) =>
        chamada.businessId === business.id &&
        chamada.situacao === 'aceita' &&
        chamada.entregadorId &&
        chamada.etapa !== 'entregue'
    );
    const lista = await Promise.all(
      ativas.map(async (chamada) => {
        const pedido = await findOne<StorefrontOrder>('storefront-orders', chamada.id);
        const presenca = presencas.find((item) => item.id === chamada.entregadorId);
        const entregador = entregadores.find((item) => item.id === chamada.entregadorId);
        const chegando = chamada.etapa === 'indo_loja' || chamada.etapa === 'na_loja';
        const ponto =
          presenca?.latitude !== undefined && presenca.longitude !== undefined
            ? { latitude: presenca.latitude, longitude: presenca.longitude }
            : undefined;
        const destino = chegando ? chamada.loja : chamada.cliente;
        const km = ponto && destino ? kmPelasRuas(ponto, destino) : undefined;
        const velocidade = VELOCIDADE[entregador?.veiculo ?? 'moto'];
        const semSinal = presenca?.em ? Math.floor((agora - Date.parse(presenca.em)) / 60_000) : undefined;
        return {
          pedidoId: chamada.id,
          numero: pedido?.ticketNumber ?? pedido?.orderNumber,
          nome: pedido?.courierName ?? entregador?.nome ?? 'Entregador',
          veiculo: entregador?.veiculo,
          etapa: chamada.etapa ? NOME_ETAPA[chamada.etapa] : '',
          grupo: chegando ? ('chegando' as const) : ('na_rua' as const),
          naLoja: chamada.etapa === 'na_loja',
          cliente: pedido?.customerName?.split(' ')[0],
          km: km !== undefined ? Math.round(km * 10) / 10 : undefined,
          minutos: km !== undefined ? Math.max(1, Math.round((km / velocidade) * 60)) : undefined,
          semSinalMin: semSinal !== undefined && semSinal >= MINUTOS_SEM_SINAL ? semSinal : undefined
        };
      })
    );
    res.json({ entregadores: lista });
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
