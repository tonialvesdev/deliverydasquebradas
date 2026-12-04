import { Router } from 'express';
import type { StorefrontCustomerAddress, StorefrontSettings } from '../../src/types';
import { isMarketplaceCategory, sanitizeMarketplaceConfig } from '../../src/utils/marketplace';
import { mutateCollection, readCollectionBy, writeCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import { audit, requireStaffArea } from '../services/equipeInterna';
import { geocodeAddress, pointFromCep, reverseGeocode } from '../services/geocoding';
import {
  clearMarketplaceCache,
  MARKETPLACE_CONFIG_COLLECTION,
  marketplaceConfig,
  marketplaceDishes,
  marketplaceReport,
  marketplaceStores,
  lojasDaCentral,
  visaoGeralDoMarketplace
} from '../services/marketplace';
import { hasPermission } from '../services/team';
import { todosEntregadores } from '../services/redeEntregadores';
import { fechamento, marcarFechamento, mesAtual, salvarRegra } from '../services/comissao';
import { veDinheiro } from '../../src/config/equipeInterna';
import { wrap } from '../utils/asyncHandler';

/**
 * App Delivery das Quebradas (vitrine com todas as lojas): rotas públicas da lista e da busca, o ajuste "aparecer
 * no app" de cada loja e, para o administrador, comissão, destaques, banners e o relatório.
 */
const router = Router();

function pointFrom(query: Record<string, unknown>): [number, number] | undefined {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return [lat, lng];
}

router.get(
  '/stores',
  wrap(async (req, res) => {
    const [stores, config] = await Promise.all([marketplaceStores(pointFrom(req.query)), marketplaceConfig()]);
    res.set('Cache-Control', 'no-store');
    res.json({ stores, banners: config.banners });
  })
);

router.get(
  '/search',
  wrap(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 60) : '';
    res.json({ dishes: await marketplaceDishes(query) });
  })
);

const limited = new Map<string, number[]>();
/** Endereço digitado pelo cliente → coordenadas (para saber quem entrega lá). Até 20 consultas por minuto por IP. */
router.post(
  '/locate',
  wrap(async (req, res) => {
    const now = Date.now();
    const recent = (limited.get(req.ip ?? '') ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= 20) return res.status(429).json({ message: 'Muitas consultas. Aguarde um minuto.' });
    limited.set(req.ip ?? '', [...recent, now]);
    if (limited.size > 5000) limited.clear();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = (value: unknown, max = 120) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const address: StorefrontCustomerAddress = {
      cep: text(body.cep, 9).replace(/\D/g, ''),
      street: text(body.street),
      number: text(body.number, 20),
      complement: '',
      neighborhood: text(body.neighborhood),
      city: text(body.city),
      state: text(body.state, 2)
    };
    if (!address.city && address.cep.length !== 8)
      return res.status(400).json({ message: 'Informe o CEP ou a cidade.' });
    // Com rua, o ponto exato; sem rua ou sem achar, o centro do CEP.
    const exact = address.street && address.city ? await geocodeAddress(address).catch(() => null) : null;
    const point: [number, number] | null = exact
      ? [exact.latitude, exact.longitude]
      : address.cep.length === 8
        ? await pointFromCep(address.cep).catch(() => null)
        : null;
    if (!point)
      return res.status(404).json({ message: 'Não achamos esse endereço no mapa. Confira o CEP e o número.' });
    res.json({ latitude: point[0], longitude: point[1] });
  })
);

/** Ponto do "usar minha localização" → rua, bairro e cidade (para mostrar no topo e preencher a entrega). */
router.post(
  '/locate/reverse',
  wrap(async (req, res) => {
    const now = Date.now();
    const recent = (limited.get(req.ip ?? '') ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= 20) return res.status(429).json({ message: 'Muitas consultas. Aguarde um minuto.' });
    limited.set(req.ip ?? '', [...recent, now]);
    const point = pointFrom((req.body ?? {}) as Record<string, unknown>);
    if (!point) return res.status(400).json({ message: 'Localização inválida.' });
    const address = await reverseGeocode(point[0], point[1]).catch(() => null);
    res.json({ address });
  })
);

/* ---------- a loja: aparecer no app ---------- */

router.get(
  '/minha-loja',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [saved] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', business.id);
    res.json({
      listed: saved?.marketplace?.listed !== false,
      category: saved?.marketplace?.category ?? null,
      segment: business.segment,
      hasSettings: Boolean(saved)
    });
  })
);

router.put(
  '/minha-loja',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!(await hasPermission(req.userId!, 'settings')))
      return res
        .status(403)
        .json({ message: 'Seu usuário não pode mudar os ajustes da loja.', code: 'permission_required' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const marketplace: NonNullable<StorefrontSettings['marketplace']> = {
      listed: body.listed !== false,
      ...(isMarketplaceCategory(body.category) ? { category: body.category } : {})
    };
    const saved = await mutateCollection<StorefrontSettings, boolean>('storefront-settings', (items) => {
      const index = items.findIndex((item) => item.businessId === business.id);
      if (index < 0) return null;
      const next = [...items];
      next[index] = { ...items[index], marketplace, updatedAt: new Date().toISOString() };
      return { items: next, result: true };
    });
    if (!saved)
      return res
        .status(409)
        .json({ message: 'Salve antes os ajustes do seu cardápio digital (Configurações → Seu cardápio digital).' });
    clearMarketplaceCache();
    res.json({ listed: marketplace.listed, category: marketplace.category ?? null });
  })
);

/* ---------- administrador ---------- */

router.get(
  '/admin',
  requireAuth,
  wrap(requireStaffArea('plans', 'stores')),
  wrap(async (_req, res) => {
    res.json(await marketplaceConfig());
  })
);

router.put(
  '/admin',
  requireAuth,
  wrap(requireStaffArea('plans')),
  wrap(async (req, res) => {
    const config = sanitizeMarketplaceConfig(req.body);
    await writeCollection(MARKETPLACE_CONFIG_COLLECTION, [config]);
    clearMarketplaceCache();
    await audit(
      res.locals.staff?.user,
      'marketplace.config',
      `comissão ${config.commissionPercent}%, ${config.featured.length} destaque(s)`
    );
    res.json(config);
  })
);

router.get(
  '/admin/relatorio',
  requireAuth,
  wrap(requireStaffArea('plans')),
  wrap(async (req, res) => {
    const days = Math.min(365, Math.max(1, Math.floor(Number(req.query.days)) || 30));
    res.json(await marketplaceReport(days));
  })
);

/** Central: visão geral do marketplace (comissão, lojas, fila da rede de entregadores). */
router.get(
  '/admin/visao-geral',
  requireAuth,
  wrap(requireStaffArea('plans', 'stores', 'finance')),
  wrap(async (_req, res) => {
    const visao = await visaoGeralDoMarketplace(await todosEntregadores());
    // Atendimento vê só o operacional (lojas, fila da rede); vendas e comissão ficam com administrador e financeiro.
    if (veDinheiro(res.locals.staff.areas)) return res.json(visao);
    res.json({ ...visao, hoje: null, semana: null, mes: null, serie: [] });
  })
);

/** Central: as lojas, o dono e o que cada uma vendeu pelo app. */
router.get(
  '/admin/lojas',
  requireAuth,
  wrap(requireStaffArea('plans', 'stores', 'finance')),
  wrap(async (_req, res) => {
    const resultado = await lojasDaCentral();
    if (veDinheiro(res.locals.staff.areas)) return res.json({ ...resultado, veDinheiro: true });
    res.json({
      veDinheiro: false,
      lojas: resultado.lojas.map(
        ({ ultimos30: _numeros, percentualHoje: _hoje, percentualProprio: _proprio, isentoAte: _isento, ...loja }) => ({
          ...loja,
          ultimos30: { pedidos: _numeros.pedidos }
        })
      )
    });
  })
);

/** Central: comissão própria de uma loja (percentual e isenção até uma data). */
router.put(
  '/admin/lojas/:id/comissao',
  requireAuth,
  wrap(requireStaffArea('plans', 'finance')),
  wrap(async (req, res) => {
    const usuario = res.locals.staff?.user;
    const resultado = await salvarRegra(String(req.params.id), req.body ?? {}, usuario?.email ?? '');
    if (resultado && 'erro' in resultado) return res.status(400).json({ message: resultado.erro });
    await audit(usuario, 'comissao.loja', `${req.params.id} ${JSON.stringify(req.body ?? {}).slice(0, 120)}`);
    res.json({ regra: resultado });
  })
);

/** Central: fechamento da comissão de um mês, por loja. */
router.get(
  '/admin/fechamento',
  requireAuth,
  wrap(requireStaffArea('plans', 'finance')),
  wrap(async (req, res) => {
    const config = await marketplaceConfig();
    const resultado = await fechamento(String(req.query.mes ?? mesAtual()), config.commissionPercent);
    if ('erro' in resultado) return res.status(400).json({ message: resultado.erro });
    res.json(resultado);
  })
);

/** Central: marca o mês de uma loja como em aberto, cobrado ou pago. */
router.patch(
  '/admin/fechamento/:businessId/:mes',
  requireAuth,
  wrap(requireStaffArea('plans', 'finance')),
  wrap(async (req, res) => {
    const situacao = req.body?.situacao;
    if (situacao !== 'aberto' && situacao !== 'a_cobrar' && situacao !== 'pago')
      return res.status(400).json({ message: 'Situação inválida.' });
    const usuario = res.locals.staff?.user;
    const resultado = await marcarFechamento(
      String(req.params.businessId),
      String(req.params.mes),
      situacao,
      usuario?.email ?? ''
    );
    if (resultado && 'erro' in resultado) return res.status(400).json({ message: resultado.erro });
    await audit(usuario, `comissao.${situacao}`, `${req.params.businessId} ${req.params.mes}`);
    res.json(resultado);
  })
);

export default router;
