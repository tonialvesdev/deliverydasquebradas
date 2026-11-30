import { Router } from 'express';
import type { AgentId, Business, Subscription, SubscriptionPlanId, SubscriptionStatus, User } from '../../src/types';
import { randomUUID } from 'node:crypto';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentPeriod, getAccessSummary, softwarePlan, type AgentUsage } from '../services/access';
import { usdToBrl } from '../services/ai/custos';
import { currentBusiness } from '../services/currentBusiness';
import { issueOfflineLicense } from '../services/offlineLicense';
import { PLAN_CATALOG, SOFTWARE_PLANS, type SoftwarePlanId } from '../../src/config/planos';
import { wrap } from '../utils/asyncHandler';
import { createPasswordReset, resetLink, RESET_TTL_MS } from '../auth/passwordReset';
import { requirePermission } from '../services/team';
import { disableTwoFactor, usersWithTwoFactor } from '../auth/twoFactor';
import { criarConta, gerarSenhaProvisoria } from '../services/novaConta';
import { audit, staffOf } from '../services/equipeInterna';
import { createSupportSession, SUPPORT_SESSION_MINUTES } from '../auth/session';
import { recordActivity } from '../services/activity';
import { canTouchAccount } from '../services/admins';
import {
  parseExternalIncome,
  parseFixedCosts,
  type ExternalIncome,
  type FixedCost
} from '../services/assinaturasAdmin';
import { EXTERNAL_INCOME, FIXED_COSTS, liveMonth, monthlyHistory } from '../services/historicoMensal';
import { parsePlanCoupon, PLAN_COUPONS, type PlanCoupon } from '../services/cuponsPlano';
import { NPS_RESPONSES, parseNps, npsSummary, type NpsResponse } from '../services/pesquisaSatisfacao';

const router = Router();
const statuses: SubscriptionStatus[] = ['pending', 'active', 'past_due', 'cancelled', 'expired'];
const planIds: SubscriptionPlanId[] = [...SOFTWARE_PLANS, 'traffic_management'];

/** Pedido de contratação feito pela tela de planos (a cobrança ainda é manual). */
export interface PlanInterest {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  createdAt: string;
}

async function currentUser(userId: string) {
  return findOne<User>('users', userId);
}

router.get(
  '/',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await currentUser(req.userId!);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    res.json({ access: await getAccessSummary(user) });
  })
);

/**
 * Licença do uso sem internet (ver services/offlineLicense.ts). O painel busca ao abrir e de tempos em tempos;
 * sem ela, ou vencida, o app não abre as cópias guardadas no computador.
 */
router.get(
  '/offline-license',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await currentUser(req.userId!);
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    const business = await currentBusiness(user.id);
    const { license, publicKey, payload } = issueOfflineLicense({
      userId: user.id,
      businessId: business?.id ?? '',
      access: await getAccessSummary(user)
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ license, publicKey, serverTime: payload.issuedAt });
  })
);

router.post(
  '/interest',
  requireAuth,
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    // Sem pagamento integrado: registra o pedido para o administrador ativar depois de receber.
    const planId = req.body?.planId as SubscriptionPlanId;
    if (!planIds.includes(planId)) return res.status(400).json({ message: 'Plano inválido.' });
    await mutateCollection<PlanInterest, undefined>('plan-interests', (items) => ({
      items: [
        ...items.filter((item) => item.userId !== req.userId || item.planId !== planId),
        { id: randomUUID(), userId: req.userId!, planId, createdAt: new Date().toISOString() }
      ],
      result: undefined
    }));
    res.status(202).json({
      message: 'Pedido recebido! Nossa equipe vai falar com você para combinar o pagamento e ativar o plano.'
    });
  })
);

router.get(
  '/admin/users',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: staff, areas } = await staffOf(req.userId!);
    // Nome das lojas de cada conta: a busca do admin acha a loja pelo nome dela.
    const storeNames = new Map<string, string>();
    for (const business of await readCollection<Business>('businesses'))
      if (business.name?.trim())
        storeNames.set(
          business.userId,
          [storeNames.get(business.userId), business.name.trim()].filter(Boolean).join(', ')
        );
    if (!areas.includes('plans')) {
      // Atendente: só as lojas que ele cadastrou, sem planos nem dados de segurança.
      if (!areas.includes('stores')) return res.status(403).json({ message: 'Acesso administrativo necessário.' });
      const own = (await readCollection<User>('users')).filter((item) => item.createdBy === staff!.id);
      return res.json({
        users: own.map((item) => ({
          id: item.id,
          name: item.name,
          email: item.email,
          createdAt: item.createdAt,
          senhaProvisoria: item.senhaProvisoria,
          businessName: storeNames.get(item.id),
          subscriptions: [],
          interests: []
        }))
      });
    }
    // Funcionários da equipe interna ficam na aba Equipe, não na lista de clientes.
    const users = (await readCollection<User>('users')).filter((item) => !item.staffRole);
    const printers = new Map(
      (await readCollection<PrinterStatus>(PRINTER_STATUS)).map((item) => [item.businessId, item] as const)
    );
    const subscriptions = await readCollection<Subscription>('subscriptions');
    const interests = await readCollection<PlanInterest>('plan-interests');
    // Só o "sim/não" da verificação em duas etapas: o segredo fica em outra coleção e nunca sai daqui.
    const withTwoFactor = await usersWithTwoFactor();
    res.json({
      users: users.map(({ password, ...user }) => ({
        ...user,
        twoFactorEnabled: withTwoFactor.has(user.id),
        businessName: storeNames.get(user.id),
        subscriptions: subscriptions.filter((item) => item.userId === user.id),
        interests: interests.filter((item) => item.userId === user.id),
        printer: user.businessId ? printers.get(user.businessId) : undefined
      }))
    });
  })
);

/**
 * Impressora de cada loja, como o computador dela informa ao imprimir: nome, largura da comanda e a bobina que o
 * driver do Windows diz. O suporte vê no admin quem está com a largura errada (comanda cortada).
 */
const PRINTER_STATUS = 'printer-status';
type PrinterStatus = {
  id: string;
  businessId: string;
  name: string;
  connection: 'windows' | 'port' | '';
  paperMm: 58 | 80;
  driverPaperMm?: 58 | 80;
  autoFixedAt?: string;
  appVersion?: string;
  updatedAt: string;
};
const texto = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const bobina = (value: unknown) => (value === 58 || value === 80 ? value : undefined);
router.post(
  '/printer-status',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const paperMm = bobina(req.body?.paperMm);
    if (!paperMm) return res.status(400).json({ message: 'Informe a largura da bobina.' });
    const autoFixedAt = texto(req.body?.autoFixedAt, 40);
    const record: PrinterStatus = {
      id: business.id,
      businessId: business.id,
      name: texto(req.body?.name, 120),
      connection: req.body?.connection === 'windows' || req.body?.connection === 'port' ? req.body.connection : '',
      paperMm,
      driverPaperMm: bobina(req.body?.driverPaperMm),
      autoFixedAt: autoFixedAt && !Number.isNaN(Date.parse(autoFixedAt)) ? autoFixedAt : undefined,
      appVersion: texto(req.body?.appVersion, 20) || undefined,
      updatedAt: new Date().toISOString()
    };
    await mutateCollection<PrinterStatus, true>(PRINTER_STATUS, (items) => ({
      items: [...items.filter((item) => item.businessId !== business.id), record],
      result: true
    }));
    res.json({ ok: true });
  })
);

/**
 * Custo de IA por loja no mês (?mes=AAAA-MM; sem ele, o mês atual): usos de cada agente, custo estimado em
 * reais e a mensalidade do plano, para comparar. Só quem cuida dos planos.
 */
router.get(
  '/admin/ai-costs',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { areas } = await staffOf(req.userId!);
    if (!areas.includes('plans')) return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const asked = typeof req.query.mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.mes);
    const month = asked ? String(req.query.mes) : currentPeriod().key.slice(0, 7);
    const periodStart = `${month}-01T00:00:00.000Z`;
    const usage = (await readCollection<AgentUsage>('agent-usage')).filter((item) => item.periodStart === periodStart);
    const users = new Map((await readCollection<User>('users')).map((item) => [item.id, item]));
    const businesses = await readCollection<Business>('businesses');
    const subscriptions = await readCollection<Subscription>('subscriptions');
    const usdBrl = usdToBrl();
    const byUser = new Map<string, AgentUsage[]>();
    for (const item of usage) byUser.set(item.userId, [...(byUser.get(item.userId) ?? []), item]);
    const stores = [...byUser].map(([userId, items]) => {
      const user = users.get(userId);
      const software = user
        ? softwarePlan(
            subscriptions.filter((item) => item.userId === userId),
            user
          )
        : null;
      const plan = software?.plan ?? null;
      const costMicros = items.reduce((sum, item) => sum + (item.costMicros ?? 0), 0);
      return {
        userId,
        name: businesses.find((item) => item.userId === userId)?.name || user?.name || 'Conta removida',
        email: user?.email ?? '',
        plan,
        trial: software?.status === 'trial',
        uses: Object.fromEntries(items.map((item) => [item.agentId, item.count])) as Partial<Record<AgentId, number>>,
        totalUses: items.reduce((sum, item) => sum + item.count, 0),
        costBrl: Math.round((costMicros / 1_000_000) * usdBrl * 100) / 100,
        priceBrl:
          plan && software?.status === 'active' ? (PLAN_CATALOG.find((item) => item.id === plan)?.price ?? 0) : 0
      };
    });
    stores.sort((a, b) => b.costBrl - a.costBrl || b.totalUses - a.totalUses);
    res.json({
      month,
      usdBrl,
      totalCostBrl: Math.round(stores.reduce((sum, item) => sum + item.costBrl, 0) * 100) / 100,
      stores
    });
  })
);

/**
 * Painel "Assinaturas": contas ativas, em teste e inativas, assinaturas por plano, receita mensal, o resultado do
 * mês (receita menos IA e custos fixos) e o histórico mês a mês. Só o administrador.
 */
router.get(
  '/admin/subscriptions',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { areas } = await staffOf(req.userId!);
    if (!areas.includes('plans')) return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const live = await liveMonth(new Date());
    res.json({
      ...live.overview,
      month: live.result.month,
      monthElapsed: live.elapsed,
      usdBrl: live.usdBrl,
      aiCostBrl: live.result.aiCostBrl,
      aiCostProjectedBrl: live.result.aiCostProjectedBrl,
      fixedCosts: live.fixedCosts,
      fixedCostsBrl: live.result.fixedCostsBrl,
      profitBrl: live.result.profitBrl,
      externalIncome: live.externalIncome,
      history: await monthlyHistory(live.result, live)
    });
  })
);

/** Cupons de desconto dos planos (só o administrador). */
router.get(
  '/admin/plan-coupons',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { areas } = await staffOf(req.userId!);
    if (!areas.includes('plans')) return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const coupons = await readCollection<PlanCoupon>(PLAN_COUPONS);
    res.json({ coupons: coupons.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  })
);

router.post(
  '/admin/plan-coupons',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const coupon = parsePlanCoupon(req.body, randomUUID);
    if (!coupon)
      return res.status(400).json({
        message:
          'Confira o cupom: código com 3 letras ou mais, desconto de 1% a 90%, limite e validade (hoje ou depois).'
      });
    const created = await mutateCollection<PlanCoupon, PlanCoupon | 'duplicate'>(PLAN_COUPONS, (items) =>
      items.some((item) => item.code === coupon.code)
        ? { items, result: 'duplicate' }
        : { items: [...items, coupon], result: coupon }
    );
    if (created === 'duplicate') return res.status(409).json({ message: 'Já existe um cupom com este código.' });
    await audit(admin, 'criou cupom de plano', `${coupon.code}: ${coupon.percentOff}%`);
    res.status(201).json({ coupon });
  })
);

router.patch(
  '/admin/plan-coupons/:id',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const active = req.body?.active === true;
    const updated = await mutateCollection<PlanCoupon, PlanCoupon>(PLAN_COUPONS, (items) => {
      const index = items.findIndex((item) => item.id === req.params.id);
      if (index < 0) return null;
      const next = [...items];
      next[index] = { ...items[index], active };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Cupom não encontrado.' });
    await audit(admin, active ? 'reativou cupom de plano' : 'pausou cupom de plano', updated.code);
    res.json({ coupon: updated });
  })
);

/** Pesquisa de satisfação (nota de 0 a 10): o lojista responde no painel; a média e os comentários vão ao admin. */
router.post(
  '/nps',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
    const business = await currentBusiness(req.userId!);
    if (!user || !business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const answer = parseNps(req.body, randomUUID, user, business);
    if (!answer) return res.status(400).json({ message: 'Escolha uma nota de 0 a 10.' });
    // Respondeu de novo em menos de 30 dias (outro computador, outra pessoa da loja): vale a resposta nova.
    const recent = (item: NpsResponse) =>
      item.businessId === answer.businessId &&
      Date.parse(answer.createdAt) - Date.parse(item.createdAt) < 30 * 86_400_000;
    await mutateCollection<NpsResponse, true>(NPS_RESPONSES, (items) => ({
      items: [...items.filter((item) => !recent(item)), answer],
      result: true
    }));
    res.status(201).json({ ok: true });
  })
);

router.get(
  '/admin/nps',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { areas } = await staffOf(req.userId!);
    if (!areas.includes('plans')) return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    res.json(npsSummary(await readCollection<NpsResponse>(NPS_RESPONSES)));
  })
);

/** Recebimento fora do sistema (tráfego pago, dinheiro, transferência): entra na receita do mês em que chegou. */
router.post(
  '/admin/external-income',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const item = parseExternalIncome(req.body, randomUUID);
    if (!item)
      return res.status(400).json({
        message: 'Confira o recebimento: descrição, categoria, valor em reais e o dia (hoje ou antes).'
      });
    await mutateCollection<ExternalIncome, true>(EXTERNAL_INCOME, (items) => ({
      items: [...items, item],
      result: true
    }));
    await audit(
      admin,
      'recebimento fora do sistema',
      `${item.description}: R$ ${item.amountBrl.toFixed(2).replace('.', ',')} em ${item.receivedOn}`
    );
    res.status(201).json({ item });
  })
);

router.delete(
  '/admin/external-income/:id',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const removed = await mutateCollection<ExternalIncome, ExternalIncome>(EXTERNAL_INCOME, (items) => {
      const found = items.find((item) => item.id === req.params.id);
      return found ? { items: items.filter((item) => item.id !== found.id), result: found } : null;
    });
    if (!removed) return res.status(404).json({ message: 'Recebimento não encontrado.' });
    await audit(admin, 'apagou recebimento fora do sistema', `${removed.description}: ${removed.receivedOn}`);
    res.json({ ok: true });
  })
);

/** Custos fixos do mês (servidor, domínio...): o painel desconta da receita para mostrar o lucro real. */
router.put(
  '/admin/fixed-costs',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const items = parseFixedCosts(req.body?.items, randomUUID);
    if (!items)
      return res.status(400).json({ message: 'Confira os custos: cada um precisa de um nome e de um valor em reais.' });
    await mutateCollection<FixedCost, true>(FIXED_COSTS, () => ({ items, result: true }));
    await audit(
      admin,
      'custos fixos',
      items.map((item) => `${item.name}: R$ ${item.monthlyBrl.toFixed(2).replace('.', ',')}`).join(' · ')
    );
    res.json({ fixedCosts: items });
  })
);

/** Quantas lojas a conta pode ter (várias lojas na mesma conta). Só o administrador. */
router.put(
  '/admin/users/:userId/store-limit',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário (com a verificação em duas etapas).' });
    const limit = Number(req.body?.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20)
      return res.status(400).json({ message: 'Informe de 1 a 20 lojas.' });
    const userId = String(req.params.userId);
    const updated = await mutateCollection<User, User>('users', (items) => {
      const index = items.findIndex((item) => item.id === userId && !item.staffRole);
      if (index < 0) return null;
      const next = [...items];
      next[index] = { ...items[index], storeLimit: limit };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Usuário não encontrado.' });
    await audit(admin, 'lojas liberadas', `${updated.email}: ${limit}`);
    res.json({ storeLimit: limit });
  })
);

router.put(
  '/admin/users/:userId/subscriptions/:planId',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    // Só o administrador, e com a verificação em duas etapas ligada.
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário (com a verificação em duas etapas).' });
    const planId = req.params.planId as SubscriptionPlanId;
    const userId = String(req.params.userId);
    const status = req.body?.status as SubscriptionStatus;
    if (!planIds.includes(planId) || !statuses.includes(status))
      return res.status(400).json({ message: 'Plano ou status inválido.' });
    if (!(await currentUser(userId))) return res.status(404).json({ message: 'Usuário não encontrado.' });
    const now = new Date().toISOString();
    const subscription = await mutateCollection<Subscription, Subscription>('subscriptions', (items) => {
      const index = items.findIndex((item) => item.userId === userId && item.planId === planId);
      const limits =
        req.body?.limits && typeof req.body.limits === 'object'
          ? (req.body.limits as Partial<Record<AgentId, number>>)
          : undefined;
      const base = {
        userId,
        planId,
        status,
        limits,
        currentPeriodEndsAt: req.body?.currentPeriodEndsAt,
        updatedAt: now
      };
      if (index < 0) {
        const created: Subscription = {
          id: randomUUID(),
          ...base,
          createdAt: now,
          startedAt: status === 'active' ? now : undefined
        };
        return { items: [...items, created], result: created };
      }
      const next = [...items];
      next[index] = {
        ...next[index],
        ...base,
        limits: limits ?? next[index].limits,
        cancelledAt: status === 'cancelled' ? now : next[index].cancelledAt
      };
      return { items: next, result: next[index] };
    });
    // Os planos do sistema são um só por vez: ativar um encerra os outros.
    if (status === 'active' && SOFTWARE_PLANS.includes(planId as SoftwarePlanId)) {
      await mutateCollection<Subscription, undefined>('subscriptions', (items) => {
        const others = items.some(
          (item) =>
            item.userId === userId &&
            item.planId !== planId &&
            SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId) &&
            item.status === 'active'
        );
        return others
          ? {
              items: items.map((item) =>
                item.userId === userId &&
                item.planId !== planId &&
                SOFTWARE_PLANS.includes(item.planId as SoftwarePlanId) &&
                item.status === 'active'
                  ? { ...item, status: 'cancelled' as const, cancelledAt: now, updatedAt: now }
                  : item
              ),
              result: undefined
            }
          : null;
      });
    }
    await mutateCollection<PlanInterest, undefined>('plan-interests', (items) =>
      items.some((item) => item.userId === userId && item.planId === planId)
        ? { items: items.filter((item) => item.userId !== userId || item.planId !== planId), result: undefined }
        : null
    );
    if (planId === 'traffic_management') {
      await mutateCollection<User, undefined>('users', (items) => ({
        items: items.map((user) =>
          user.id !== userId || user.role === 'admin'
            ? user
            : { ...user, role: status === 'active' ? 'traffic_client' : 'user' }
        ),
        result: undefined
      }));
    }
    res.json({ subscription });
  })
);

/**
 * Consultor cria a conta do cliente: e-mail, nome e estabelecimento. A senha é gerada aqui e
 * mostrada uma única vez ao consultor, que a passa ao cliente; o cliente troca pela dele quando
 * quiser (Minha conta) ou pelo link de redefinição.
 */
router.post(
  '/admin/users',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('stores'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const texto = (valor: unknown) => (typeof valor === 'string' ? valor.trim() : '');
    const name = texto(req.body?.name);
    const email = texto(req.body?.email).toLowerCase();
    const businessName = texto(req.body?.businessName);
    if (!name || !businessName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res
        .status(400)
        .json({ message: 'Preencha o nome do cliente, um e-mail válido e o nome do estabelecimento.' });
    const password = gerarSenhaProvisoria();
    const criada = await criarConta({
      name,
      email,
      password,
      businessName,
      senhaProvisoria: true,
      createdBy: admin.id
    });
    if (!criada) return res.status(409).json({ message: 'Já existe uma conta com este e-mail.' });
    console.log(`[maispedido] conta de ${email} criada por ${admin.email}.`);
    await audit(admin, 'loja cadastrada', businessName);
    const { password: _hash, ...user } = criada.user;
    res.status(201).json({ user, password });
  })
);

/**
 * Acesso de suporte: o administrador entra na conta do cliente para configurar por ele (cardápio, áreas de
 * entrega, impressora...). Vale 2 horas, fica no registro da equipe interna e nas Atividades da loja, e não
 * mexe em senha, e-mail, verificação em duas etapas, privacidade, cópias de segurança nem cobrança.
 */
router.post(
  '/admin/users/:userId/support-session',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || admin.role !== 'admin' || !areas.includes('plans'))
      return res
        .status(403)
        .json({ message: 'Só o administrador (com a verificação em duas etapas) entra nas contas.' });
    const user = await currentUser(String(req.params.userId));
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    if (user.id === admin.id || user.role === 'admin' || user.staffRole || user.teamRole)
      return res.status(400).json({ message: 'O acesso de suporte é só para a conta do dono de uma loja.' });
    const token = createSupportSession(user.id, admin.id);
    await audit(admin, 'acesso de suporte', user.email);
    await recordActivity(
      { userId: user.id, supportBy: { id: admin.id, name: admin.name?.trim() || 'Suporte' } },
      'support.access',
      `Acesso de até ${SUPPORT_SESSION_MINUTES / 60} horas para ajudar na configuração.`
    );
    res.json({
      token,
      expiresAt: new Date(Date.now() + SUPPORT_SESSION_MINUTES * 60_000).toISOString(),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        businessId: user.businessId,
        createdAt: user.createdAt,
        avatarUrl: user.avatarUrl
      }
    });
  })
);

/** Suporte: link de redefinição de senha para enviar ao cliente (WhatsApp, e-mail). Vale 1 hora. */
router.post(
  '/admin/users/:userId/password-link',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('stores'))
      return res.status(403).json({ message: 'Acesso administrativo necessário.' });
    const user = await currentUser(String(req.params.userId));
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    // Atendente só gera link das lojas que ele cadastrou (nunca de administrador ou de outro funcionário).
    if (!areas.includes('plans') && (user.createdBy !== admin.id || user.role === 'admin' || user.staffRole))
      return res.status(403).json({ message: 'Você só pode reenviar o acesso das lojas que cadastrou.' });
    if (!canTouchAccount(admin, user))
      return res.status(403).json({ message: 'Só o administrador principal mexe no acesso de outro administrador.' });
    const token = await createPasswordReset(user.id);
    await audit(admin, 'link de senha', user.email);
    res.json({ link: resetLink(req, token), expiresInMinutes: RESET_TTL_MS / 60_000 });
  })
);

/**
 * Suporte: desliga a verificação em duas etapas de quem perdeu o celular e os códigos de
 * recuperação. Só o administrador faz, depois de confirmar a identidade do cliente por fora.
 */
router.post(
  '/admin/users/:userId/two-factor/disable',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    // Só o administrador, e com a verificação em duas etapas ligada.
    const { user: admin, areas } = await staffOf(req.userId!);
    if (!admin || !areas.includes('plans'))
      return res.status(403).json({ message: 'Acesso administrativo necessário (com a verificação em duas etapas).' });
    const user = await currentUser(String(req.params.userId));
    if (!user) return res.status(404).json({ message: 'Usuário não encontrado.' });
    if (!canTouchAccount(admin, user))
      return res.status(403).json({ message: 'Só o administrador principal mexe no acesso de outro administrador.' });
    const removed = await disableTwoFactor(user.id);
    await audit(admin, 'verificação em duas etapas desativada', user.email);
    console.warn(`[maispedido] 2FA de ${user.email} desativada pelo administrador ${admin.email}.`);
    res.json({ disabled: Boolean(removed) });
  })
);

export default router;
