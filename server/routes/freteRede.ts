import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { StorefrontOrder, User } from '../../src/types';
import { configValida, type CampanhaDeFrete, type QuemPaga } from '../../src/utils/freteRede';
import { findOne, readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { campanhasDeFrete, configDaRede, salvarCampanha, salvarConfigDaRede } from '../services/configRede';
import { COLECAO_CHAMADAS, type Chamada } from '../services/despachoRede';
import { audit, requireStaffArea } from '../services/equipeInterna';
import { wrap } from '../utils/asyncHandler';

/** Central · Frete e repasse da rede (financeiro): configuração, campanhas de frete e a margem das entregas. */
const router = Router();
router.use(requireAuth, wrap(requireStaffArea('finance')));

const quem = (res: import('express').Response) => res.locals.staff.user as User;

router.get(
  '/',
  wrap(async (_req, res) => {
    res.json({ config: await configDaRede(), campanhas: await campanhasDeFrete() });
  })
);

router.put(
  '/config',
  wrap(async (req: AuthenticatedRequest, res) => {
    const config = configValida(req.body, await configDaRede());
    if (typeof config === 'string') return res.status(400).json({ message: config });
    const usuario = quem(res);
    const salva = await salvarConfigDaRede(config, usuario.name || usuario.email);
    await audit(usuario, 'frete da rede alterado', JSON.stringify(config).slice(0, 300));
    res.json({ config: salva });
  })
);

const QUEM_PAGA: QuemPaga[] = ['ddq', 'loja', 'meio'];
const dia = (valor: unknown) => (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : null);

/** Cria ou atualiza uma campanha de frete (frete grátis ou desconto), com quem paga a diferença. */
router.post(
  '/campanhas',
  wrap(async (req: AuthenticatedRequest, res) => {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    const nome = typeof corpo.nome === 'string' ? corpo.nome.trim().slice(0, 60) : '';
    const tipo = corpo.tipo === 'desconto' ? 'desconto' : 'gratis';
    const quemPaga = QUEM_PAGA.find((item) => item === corpo.quemPaga);
    const de = dia(corpo.de);
    const ate = dia(corpo.ate);
    const descontoCentavos =
      typeof corpo.descontoCentavos === 'number' && Number.isInteger(corpo.descontoCentavos)
        ? corpo.descontoCentavos
        : 0;
    if (nome.length < 3) return res.status(400).json({ message: 'Dê um nome para a campanha.' });
    if (!quemPaga) return res.status(400).json({ message: 'Escolha quem paga a diferença.' });
    if (!de || !ate || ate < de) return res.status(400).json({ message: 'Confira as datas de início e fim.' });
    if (tipo === 'desconto' && (descontoCentavos <= 0 || descontoCentavos > 10_000))
      return res.status(400).json({ message: 'Informe o desconto no frete (até R$ 100).' });
    const lojas = Array.isArray(corpo.lojas)
      ? corpo.lojas.filter((item): item is string => typeof item === 'string').slice(0, 200)
      : [];
    const id = typeof corpo.id === 'string' && corpo.id ? corpo.id : randomUUID();
    const anterior = (await campanhasDeFrete()).find((item) => item.id === id);
    const campanha: CampanhaDeFrete = {
      id,
      nome,
      tipo,
      ...(tipo === 'desconto' ? { descontoCentavos } : {}),
      quemPaga,
      lojas,
      de,
      ate,
      ativa: corpo.ativa !== false,
      criadaEm: anterior?.criadaEm ?? new Date().toISOString()
    };
    await salvarCampanha(campanha);
    await audit(quem(res), 'campanha de frete salva', `${campanha.nome} ${campanha.de} a ${campanha.ate}`);
    res.json({ campanha });
  })
);

/**
 * Margem das entregas da rede nos últimos 30 dias: frete cobrado do cliente e repasse ao entregador, e quanto as
 * campanhas custaram ao DDQ e às lojas. Ajuda a equipe a decidir os valores.
 */
router.get(
  '/margem',
  wrap(async (_req, res) => {
    const desde = Date.now() - 30 * 86_400_000;
    const chamadas = (await readCollection<Chamada>(COLECAO_CHAMADAS)).filter(
      (item) => item.situacao === 'entregue' && Date.parse(item.entregueEm ?? '') >= desde
    );
    let frete = 0;
    let repasse = 0;
    let negativas = 0;
    let gorjetas = 0;
    for (const chamada of chamadas) {
      const pedido = await findOne<StorefrontOrder>('storefront-orders', chamada.id);
      const cobrado = Math.round((pedido?.deliveryFee ?? 0) * 100);
      frete += cobrado;
      repasse += chamada.repasseCentavos;
      gorjetas += Math.round((pedido?.gorjeta ?? 0) * 100);
      if (cobrado < chamada.repasseCentavos) negativas += 1;
    }
    const campanhas = new Map<string, { nome: string; usos: number; ddqCentavos: number; lojaCentavos: number }>();
    for (const pedido of await readCollection<StorefrontOrder>('storefront-orders')) {
      if (!pedido.campanhaFrete || Date.parse(pedido.createdAt) < desde || pedido.status === 'cancelled') continue;
      const atual = campanhas.get(pedido.campanhaFrete.id) ?? {
        nome: pedido.campanhaFrete.nome,
        usos: 0,
        ddqCentavos: 0,
        lojaCentavos: 0
      };
      campanhas.set(pedido.campanhaFrete.id, {
        ...atual,
        usos: atual.usos + 1,
        ddqCentavos: atual.ddqCentavos + pedido.campanhaFrete.ddqCentavos,
        lojaCentavos: atual.lojaCentavos + pedido.campanhaFrete.lojaCentavos
      });
    }
    res.json({
      entregas: chamadas.length,
      freteCentavos: frete,
      repasseCentavos: repasse,
      margemCentavos: frete - repasse,
      negativas,
      gorjetasCentavos: gorjetas,
      campanhas: [...campanhas.entries()].map(([id, valor]) => ({ id, ...valor }))
    });
  })
);

export default router;
