import { Router } from 'express';
import type { StorefrontOrder, StorefrontSettings } from '../../src/types';
import { comissaoDoPedido, percentualDaLoja } from '../../src/utils/comissao';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { regrasDeComissao } from '../services/comissao';
import { painelOperacional } from '../../src/utils/painelOperacional';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { marketplaceConfig } from '../services/marketplace';
import { endRushPause, pausarLoja } from '../services/prazo';
import { hasPermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { resolvePublicStore } from './storefront';

/**
 * Gestor da loja: status (aberta, pausada ou fechada) com pausa rápida, painel operacional do Início e o
 * financeiro dos pedidos que vieram pela vitrine do app.
 */
const router = Router();
router.use(requireAuth);

const dias = (valor: unknown, padrao: number) => {
  const numero = Math.floor(Number(valor));
  return [1, 7, 15, 30, 90].includes(numero) ? numero : padrao;
};

router.get(
  '/status',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [saved] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id);
    const resolved = saved ? await resolvePublicStore(saved.slug) : null;
    if (!saved || !resolved) return res.json({ situacao: 'sem-cardapio' as const });
    const situacao = resolved.busyUntil
      ? ('pausada' as const)
      : !saved.acceptingOrders
        ? ('fechada' as const)
        : resolved.settings.acceptingOrders
          ? ('aberta' as const)
          : ('fora-do-horario' as const);
    res.set('Cache-Control', 'no-store');
    res.json({ situacao, ate: resolved.busyUntil, horario: resolved.opening.text || undefined });
  })
);

router.post(
  '/pausa',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'orders')))
      return res.status(403).json({ message: 'Seu usuário não pode pausar a loja.', code: 'permission_required' });
    const minutos = Math.floor(Number(req.body?.minutos));
    if (![15, 30, 60, 120].includes(minutos))
      return res.status(400).json({ message: 'Escolha 15, 30, 60 ou 120 minutos.' });
    const ate = await pausarLoja(business.id, minutos);
    if (!ate) return res.status(409).json({ message: 'Salve antes os ajustes do cardápio digital.' });
    res.json({ situacao: 'pausada', ate });
  })
);

router.delete(
  '/pausa',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'orders')))
      return res.status(403).json({ message: 'Seu usuário não pode reabrir a loja.', code: 'permission_required' });
    await endRushPause(business.id);
    res.json({ ok: true });
  })
);

router.get(
  '/painel',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'reports')))
      return res.status(403).json({ message: 'Seu usuário não vê os relatórios.', code: 'permission_required' });
    const pedidos = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.set('Cache-Control', 'no-store');
    res.json(painelOperacional(pedidos, dias(req.query.dias, 7)));
  })
);

/** Financeiro do app: vendas pela vitrine, comissão e o que fica com a loja, com a lista dos pedidos. */
router.get(
  '/financeiro',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'reports')))
      return res.status(403).json({ message: 'Seu usuário não vê os relatórios.', code: 'permission_required' });
    const periodo = dias(req.query.dias, 30);
    const desde = Date.now() - periodo * 86_400_000;
    const [pedidos, config, regras] = await Promise.all([
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      marketplaceConfig(),
      regrasDeComissao()
    ]);
    const regra = regras.get(business.id);
    const doApp = pedidos
      .filter((pedido) => pedido.marketplace && pedido.status !== 'cancelled' && Date.parse(pedido.createdAt) >= desde)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((pedido) => {
        const comissao = comissaoDoPedido(pedido, config.commissionPercent, regra);
        return {
          id: pedido.id,
          numero: pedido.orderNumber,
          cliente: pedido.customerName,
          data: pedido.createdAt,
          total: pedido.total,
          comissao,
          liquido: Math.round((pedido.total - comissao) * 100) / 100
        };
      });
    const soma = (campo: 'total' | 'comissao' | 'liquido') =>
      Math.round(doApp.reduce((total, pedido) => total + pedido[campo], 0) * 100) / 100;
    res.json({
      dias: periodo,
      // O percentual que vale hoje para a loja (com a regra própria dela, se houver).
      comissaoPercentual: percentualDaLoja(config.commissionPercent, regra, saoPauloDay(new Date())),
      pedidos: doApp.length,
      vendas: soma('total'),
      comissao: soma('comissao'),
      liquido: soma('liquido'),
      lista: doApp.slice(0, 200)
    });
  })
);

export default router;
