import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Coupon, Customer, MetaLead, StorefrontOrder, StoredLead, User, WhatsAppMessage } from '../../src/types';
import { campaignResults, MAX_RECIPIENTS, selectRecipients, type Campaign } from '../../src/utils/campanhas';
import { cashbackBalance } from '../../src/utils/cashback';
import {
  cleanTags,
  LIFECYCLE_LABEL,
  type LeadStatus,
  type LifecycleStage,
  phoneDigits,
  phoneKey
} from '../../src/utils/crm';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { businessFeatures, requireFeature } from '../services/access';
import { isMarketplace, salesByChannel, type PlatformSale } from '../../src/utils/canalDeVenda';
import { crmCustomers, crmLeads, customerHistory, whatsappSuggestions } from '../services/crm';
import { currentBusiness } from '../services/currentBusiness';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';

/** CRM: clientes, relacionamento e funil de vendas (painel da loja). */
const router = Router();
router.use(requireAuth, requirePermission('customers'), requireFeature('crm'));

interface IgnoredSuggestion {
  id: string;
  businessId: string;
  phone: string;
  /** Nome do contato no WhatsApp, para a lista de ignorados. */
  name?: string;
  createdAt: string;
}

const PLATFORM_SALES = 'platform-sales';
const STATUSES: LeadStatus[] = ['new', 'contacted', 'qualified', 'won', 'lost'];
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

async function businessFor(req: AuthenticatedRequest) {
  return currentBusiness(req.userId!);
}

async function leadsOf(businessId: string) {
  const [stored, meta, orders] = await Promise.all([
    readCollectionBy<StoredLead>('crm-leads', 'businessId', businessId),
    readCollectionBy<MetaLead>('meta-leads', 'businessId', businessId),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId)
  ]);
  return crmLeads(stored, meta, orders);
}

router.get(
  '/customers',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [customers, orders] = await Promise.all([
      readCollectionBy<Customer>('customers', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    res.json(crmCustomers(customers, orders));
  })
);

/**
 * Quanto a loja vendeu em cada plataforma (iFood, 99Food, cardápio, WhatsApp, balcão e, com o Pixel no
 * plano, Instagram e Facebook). Conta todos os pedidos, até os sem telefone do cliente (os do iFood).
 */
router.get(
  '/channels',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const days = [7, 30, 90].includes(Number(req.query.dias)) ? Number(req.query.dias) : 30;
    const [orders, features, platformSales] = await Promise.all([
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      businessFeatures(business.id),
      readCollectionBy<PlatformSale>(PLATFORM_SALES, 'businessId', business.id)
    ]);
    res.json({
      days,
      socialTracking: features.includes('pixel'),
      channels: salesByChannel(orders, Date.now() - days * 86_400_000, platformSales)
    });
  })
);

/** Vendas do 99Food (e do iFood sem integração) lançadas à mão: só para o CRM, nunca viram comanda. */
router.get(
  '/platform-sales',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const sales = (await readCollectionBy<PlatformSale>(PLATFORM_SALES, 'businessId', business.id))
      .filter((sale) => sale.from === 'manual')
      .sort((a, b) => b.soldAt.localeCompare(a.soldAt) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
    res.json(sales);
  })
);

router.post(
  '/platform-sales',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!isMarketplace(body.platform)) return res.status(400).json({ message: 'Escolha iFood ou 99Food.' });
    const day = typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : '';
    // Meio-dia no horário de Brasília: o dia lançado não muda de data em nenhum fuso.
    const soldAt = day ? Date.parse(`${day}T15:00:00Z`) : NaN;
    if (!Number.isFinite(soldAt) || soldAt > Date.now() + 86_400_000 || Date.now() - soldAt > 400 * 86_400_000)
      return res.status(400).json({ message: 'Escolha um dia dos últimos 12 meses.' });
    const orders = Number(body.orders);
    if (!Number.isInteger(orders) || orders < 1 || orders > 5000)
      return res.status(400).json({ message: 'Informe quantos pedidos (de 1 a 5000).' });
    const total = Math.round(Number(body.total) * 100) / 100;
    if (!(total > 0) || total > 1_000_000) return res.status(400).json({ message: 'Informe o valor vendido.' });
    const sale: PlatformSale = {
      id: randomUUID(),
      businessId: business.id,
      platform: body.platform,
      orders,
      total,
      soldAt: new Date(soldAt).toISOString(),
      status: 'ok',
      from: 'manual',
      createdAt: new Date().toISOString()
    };
    await mutateCollection<PlatformSale, true>(PLATFORM_SALES, (items) => ({ items: [...items, sale], result: true }));
    res.status(201).json(sale);
  })
);

router.delete(
  '/platform-sales/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const removed = await mutateCollection<PlatformSale, true>(PLATFORM_SALES, (items) => {
      const next = items.filter(
        (item) => !(item.id === req.params.id && item.businessId === business.id && item.from === 'manual')
      );
      return next.length === items.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Lançamento não encontrado.' });
    res.status(204).end();
  })
);

router.get(
  '/customers/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [customers, orders] = await Promise.all([
      readCollectionBy<Customer>('customers', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    const customer = customers.find((item) => item.id === req.params.id);
    if (!customer) return res.status(404).json({ message: 'Cliente não encontrado.' });
    const [summary] = crmCustomers([customer], orders);
    const key = phoneKey(customer.phone);
    const cashback = cashbackBalance(orders.filter((order) => phoneKey(order.customerPhone) === key));
    res.json({ customer: summary, ...customerHistory(customer, orders), cashback });
  })
);

/** Etiquetas e anotações do cliente. */
router.put(
  '/customers/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const tags = cleanTags(req.body?.tags);
    const notes = text(req.body?.notes, 1000);
    const updated = await mutateCollection<Customer, Customer>('customers', (customers) => {
      const index = customers.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const customer = { ...customers[index], tags, notes };
      const next = [...customers];
      next[index] = customer;
      return { items: next, result: customer };
    });
    if (!updated) return res.status(404).json({ message: 'Cliente não encontrado.' });
    res.json({ tags: updated.tags ?? [], notes: updated.notes ?? '' });
  })
);

router.get(
  '/leads',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const leads = await leadsOf(business.id);
    const [messages, customers, ignored] = await Promise.all([
      readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id),
      readCollectionBy<Customer>('customers', 'businessId', business.id),
      readCollectionBy<IgnoredSuggestion>('crm-ignored', 'businessId', business.id)
    ]);
    res.json({
      leads,
      whatsappSuggestions: whatsappSuggestions(
        messages,
        customers,
        leads,
        new Date(),
        7,
        ignored.map((item) => item.phone)
      )
    });
  })
);

/** "Ignorar" uma conversa das sugestões: o número não aparece mais na lista do funil. */
router.post(
  '/leads/ignore',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const phone = phoneKey(text(req.body?.phone, 24));
    if (phone.length < 10 || phone.length > 15) return res.status(400).json({ message: 'Número inválido.' });
    const name = text(req.body?.name, 80);
    await mutateCollection<IgnoredSuggestion, undefined>('crm-ignored', (items) => ({
      items: items.some((item) => item.businessId === business.id && item.phone === phone)
        ? items
        : [
            ...items,
            {
              id: randomUUID(),
              businessId: business.id,
              phone,
              ...(name ? { name } : {}),
              createdAt: new Date().toISOString()
            }
          ],
      result: undefined
    }));
    res.status(204).end();
  })
);

/** Lista de ignorados do funil (para desfazer um "Ignorar" feito sem querer). */
router.get(
  '/leads/ignored',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const items = await readCollectionBy<IgnoredSuggestion>('crm-ignored', 'businessId', business.id);
    res.json(
      items
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(({ id, phone, name, createdAt }) => ({ id, phone, name: name ?? '', createdAt }))
    );
  })
);

/** Desfaz o "Ignorar": o número volta a aparecer nas sugestões quando mandar mensagem. */
router.delete(
  '/leads/ignored/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const id = String(req.params.id);
    const removed = await mutateCollection<IgnoredSuggestion, boolean>('crm-ignored', (items) => {
      const next = items.filter((item) => !(item.id === id && item.businessId === business.id));
      return next.length === items.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Não encontrado.' });
    res.status(204).end();
  })
);

router.post(
  '/leads',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const name = text(req.body?.name, 80);
    const phone = text(req.body?.phone, 24);
    if (name.length < 2) return res.status(400).json({ message: 'Informe o nome do lead.' });
    if (phone && (phoneDigits(phone).length < 10 || phoneDigits(phone).length > 15))
      return res.status(400).json({ message: 'Informe um WhatsApp válido com DDD.' });
    const now = new Date().toISOString();
    const lead: StoredLead = {
      id: randomUUID(),
      businessId: business.id,
      source: req.body?.source === 'whatsapp' ? 'whatsapp' : 'manual',
      name,
      phone,
      email: text(req.body?.email, 120),
      status: 'new',
      notes: text(req.body?.notes, 1000),
      createdAt: now,
      updatedAt: now
    };
    await mutateCollection<StoredLead, undefined>('crm-leads', (items) => ({
      items: [...items, lead],
      result: undefined
    }));
    res.status(201).json((await leadsOf(business.id)).find((item) => item.id === lead.id));
  })
);

/** Muda a etapa e/ou as anotações. Leads da Meta (id "meta:…") são atualizados na coleção da integração. */
router.patch(
  '/leads/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const status = req.body?.status as LeadStatus | undefined;
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ message: 'Etapa inválida.' });
    const notes = req.body?.notes === undefined ? undefined : text(req.body.notes, 1000);
    const id = String(req.params.id);
    const now = new Date().toISOString();

    if (id.startsWith('meta:')) {
      if (notes !== undefined) return res.status(400).json({ message: 'Leads da Meta guardam só a etapa.' });
      const metaId = id.slice('meta:'.length);
      const ok = await mutateCollection<MetaLead, boolean>('meta-leads', (items) => {
        const index = items.findIndex((item) => item.id === metaId && item.businessId === business.id);
        if (index < 0) return null;
        const next = [...items];
        next[index] = { ...items[index], status: status ?? items[index].status };
        return { items: next, result: true };
      });
      if (!ok) return res.status(404).json({ message: 'Lead não encontrado.' });
    } else {
      const ok = await mutateCollection<StoredLead, boolean>('crm-leads', (items) => {
        const index = items.findIndex((item) => item.id === id && item.businessId === business.id);
        if (index < 0) return null;
        const next = [...items];
        next[index] = {
          ...items[index],
          status: status ?? items[index].status,
          notes: notes ?? items[index].notes,
          updatedAt: now
        };
        return { items: next, result: true };
      });
      if (!ok) return res.status(404).json({ message: 'Lead não encontrado.' });
    }
    res.json((await leadsOf(business.id)).find((item) => item.id === id));
  })
);

router.delete(
  '/leads/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (String(req.params.id).startsWith('meta:'))
      return res.status(400).json({ message: 'Leads da Meta não podem ser excluídos; marque como perdido.' });
    const removed = await mutateCollection<StoredLead, boolean>('crm-leads', (items) => {
      const next = items.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
      return next.length === items.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Lead não encontrado.' });
    res.status(204).end();
  })
);

// ---------- Campanhas por segmento ----------

const MAX_CAMPAIGNS = 100;
const isStage = (value: unknown): value is LifecycleStage =>
  typeof value === 'string' && Object.hasOwn(LIFECYCLE_LABEL, value);
const campaignView = (campaign: Campaign, orders: StorefrontOrder[]) => ({
  ...campaign,
  results: campaignResults(campaign, orders)
});

router.get(
  '/campaigns',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [campaigns, orders] = await Promise.all([
      readCollectionBy<Campaign>('crm-campaigns', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id)
    ]);
    res.json(
      campaigns.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((campaign) => campaignView(campaign, orders))
    );
  })
);

router.post(
  '/campaigns',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const name = text(req.body?.name, 60);
    const message = text(req.body?.message, 700);
    const stages = Array.isArray(req.body?.stages) ? [...new Set((req.body.stages as unknown[]).filter(isStage))] : [];
    const tag = text(req.body?.tag, 30) || undefined;
    const couponCode = text(req.body?.couponCode, 30).toUpperCase() || undefined;
    if (!name) return res.status(400).json({ message: 'Dê um nome para a campanha.' });
    if (message.length < 5) return res.status(400).json({ message: 'Escreva a mensagem da campanha.' });
    if (!stages.length && !tag)
      return res.status(400).json({ message: 'Escolha pelo menos uma etapa ou uma etiqueta.' });
    if (couponCode) {
      const coupon = (await readCollectionBy<Coupon>('coupons', 'businessId', business.id)).find(
        (item) => item.code === couponCode
      );
      if (!coupon || !coupon.active) return res.status(400).json({ message: 'Esse cupom não existe ou está pausado.' });
    }
    const [customers, orders, users] = await Promise.all([
      readCollectionBy<Customer>('customers', 'businessId', business.id),
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      readCollectionBy<User>('users', 'id', req.userId!)
    ]);
    const recipients = selectRecipients(crmCustomers(customers, orders), { stages, tag });
    if (!recipients.length) return res.status(400).json({ message: 'Nenhum cliente com telefone neste segmento.' });
    if (recipients.length > MAX_RECIPIENTS)
      return res.status(400).json({
        message: `O segmento tem ${recipients.length} clientes. O limite por campanha é ${MAX_RECIPIENTS}: use uma etiqueta para dividir.`
      });
    const campaign: Campaign = {
      id: randomUUID(),
      businessId: business.id,
      name,
      message,
      stages,
      tag,
      couponCode,
      recipients: recipients.map((customer) => ({
        customerId: customer.id,
        name: customer.name,
        phone: customer.phone
      })),
      createdAt: new Date().toISOString(),
      createdBy: users[0]?.name?.trim() || 'Equipe'
    };
    const saved = await mutateCollection<Campaign, boolean>('crm-campaigns', (items) => {
      if (items.filter((item) => item.businessId === business.id).length >= MAX_CAMPAIGNS)
        return { items, result: false };
      return { items: [...items, campaign], result: true };
    });
    if (!saved)
      return res
        .status(400)
        .json({ message: `Limite de ${MAX_CAMPAIGNS} campanhas. Exclua as antigas para criar novas.` });
    res.status(201).json(campaignView(campaign, orders));
  })
);

/** Marca (ou desmarca) a mensagem como enviada para um cliente da campanha. */
router.patch(
  '/campaigns/:id/recipients/:customerId',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const sent = req.body?.sent !== false;
    const updated = await mutateCollection<Campaign, Campaign>('crm-campaigns', (items) => {
      const index = items.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      const recipientIndex = items[index].recipients.findIndex((item) => item.customerId === req.params.customerId);
      if (recipientIndex < 0) return null;
      const recipients = [...items[index].recipients];
      const { sentAt: _old, ...rest } = recipients[recipientIndex];
      recipients[recipientIndex] = sent
        ? { ...rest, sentAt: recipients[recipientIndex].sentAt ?? new Date().toISOString() }
        : rest;
      const next = [...items];
      next[index] = { ...items[index], recipients };
      return { items: next, result: next[index] };
    });
    if (!updated) return res.status(404).json({ message: 'Campanha ou cliente não encontrado.' });
    const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
    res.json(campaignView(updated, orders));
  })
);

router.delete(
  '/campaigns/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await businessFor(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const removed = await mutateCollection<Campaign, boolean>('crm-campaigns', (items) => {
      const next = items.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
      return next.length === items.length ? null : { items: next, result: true };
    });
    if (!removed) return res.status(404).json({ message: 'Campanha não encontrada.' });
    res.status(204).end();
  })
);

export default router;
