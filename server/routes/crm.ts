import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Customer, MetaLead, StorefrontOrder, StoredLead, WhatsAppMessage } from '../../src/types';
import { cashbackBalance } from '../../src/utils/cashback';
import { cleanTags, type LeadStatus, phoneDigits, phoneKey } from '../../src/utils/crm';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requireFeature } from '../services/access';
import { crmCustomers, crmLeads, customerHistory, whatsappSuggestions } from '../services/crm';
import { currentBusiness } from '../services/currentBusiness';
import { wrap } from '../utils/asyncHandler';
import { requirePermission } from '../services/team';

/** CRM: clientes, relacionamento e funil de vendas (painel da loja). */
const router = Router();
router.use(requireAuth, requirePermission('customers'), requireFeature('crm'));

const STATUSES: LeadStatus[] = ['new', 'contacted', 'qualified', 'won', 'lost'];
const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';

async function businessFor(req: AuthenticatedRequest) {
  return currentBusiness(req.userId!);
}

async function leadsOf(businessId: string) {
  const [stored, meta, orders] = await Promise.all([
    readCollectionBy<StoredLead>('crm-leads', 'businessId', businessId),
    readCollectionBy<MetaLead>('meta-leads', 'businessId', businessId),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId),
  ]);
  return crmLeads(stored, meta, orders);
}

router.get('/customers', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await businessFor(req);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const [customers, orders] = await Promise.all([
    readCollectionBy<Customer>('customers', 'businessId', business.id),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
  ]);
  res.json(crmCustomers(customers, orders));
}));

router.get('/customers/:id', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await businessFor(req);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const [customers, orders] = await Promise.all([
    readCollectionBy<Customer>('customers', 'businessId', business.id),
    readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
  ]);
  const customer = customers.find((item) => item.id === req.params.id);
  if (!customer) return res.status(404).json({ message: 'Cliente não encontrado.' });
  const [summary] = crmCustomers([customer], orders);
  const key = phoneKey(customer.phone);
  const cashback = cashbackBalance(orders.filter((order) => phoneKey(order.customerPhone) === key));
  res.json({ customer: summary, ...customerHistory(customer, orders), cashback });
}));

/** Etiquetas e anotações do cliente. */
router.put('/customers/:id', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await businessFor(req);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const tags = cleanTags(req.body?.tags);
  const notes = text(req.body?.notes, 1000);
  const updated = await mutateCollection<Customer, Customer>('customers', (customers) => {
    const index = customers.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
    if (index < 0) return null;
    const customer = { ...customers[index], tags, notes };
    const next = [...customers]; next[index] = customer;
    return { items: next, result: customer };
  });
  if (!updated) return res.status(404).json({ message: 'Cliente não encontrado.' });
  res.json({ tags: updated.tags ?? [], notes: updated.notes ?? '' });
}));

router.get('/leads', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await businessFor(req);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const leads = await leadsOf(business.id);
  const [messages, customers] = await Promise.all([
    readCollectionBy<WhatsAppMessage>('whatsapp-messages', 'businessId', business.id),
    readCollectionBy<Customer>('customers', 'businessId', business.id),
  ]);
  res.json({ leads, whatsappSuggestions: whatsappSuggestions(messages, customers, leads) });
}));

router.post('/leads', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await businessFor(req);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  const name = text(req.body?.name, 80);
  const phone = text(req.body?.phone, 24);
  if (name.length < 2) return res.status(400).json({ message: 'Informe o nome do lead.' });
  if (phone && (phoneDigits(phone).length < 10 || phoneDigits(phone).length > 15)) return res.status(400).json({ message: 'Informe um WhatsApp válido com DDD.' });
  const now = new Date().toISOString();
  const lead: StoredLead = {
    id: randomUUID(), businessId: business.id, source: req.body?.source === 'whatsapp' ? 'whatsapp' : 'manual',
    name, phone, email: text(req.body?.email, 120), status: 'new', notes: text(req.body?.notes, 1000), createdAt: now, updatedAt: now,
  };
  await mutateCollection<StoredLead, undefined>('crm-leads', (items) => ({ items: [...items, lead], result: undefined }));
  res.status(201).json((await leadsOf(business.id)).find((item) => item.id === lead.id));
}));

/** Muda a etapa e/ou as anotações. Leads da Meta (id "meta:…") são atualizados na coleção da integração. */
router.patch('/leads/:id', wrap(async (req: AuthenticatedRequest, res) => {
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
      const next = [...items]; next[index] = { ...items[index], status: status ?? items[index].status };
      return { items: next, result: true };
    });
    if (!ok) return res.status(404).json({ message: 'Lead não encontrado.' });
  } else {
    const ok = await mutateCollection<StoredLead, boolean>('crm-leads', (items) => {
      const index = items.findIndex((item) => item.id === id && item.businessId === business.id);
      if (index < 0) return null;
      const next = [...items]; next[index] = { ...items[index], status: status ?? items[index].status, notes: notes ?? items[index].notes, updatedAt: now };
      return { items: next, result: true };
    });
    if (!ok) return res.status(404).json({ message: 'Lead não encontrado.' });
  }
  res.json((await leadsOf(business.id)).find((item) => item.id === id));
}));

router.delete('/leads/:id', wrap(async (req: AuthenticatedRequest, res) => {
  const business = await businessFor(req);
  if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
  if (String(req.params.id).startsWith('meta:')) return res.status(400).json({ message: 'Leads da Meta não podem ser excluídos; marque como perdido.' });
  const removed = await mutateCollection<StoredLead, boolean>('crm-leads', (items) => {
    const next = items.filter((item) => !(item.id === req.params.id && item.businessId === business.id));
    return next.length === items.length ? null : { items: next, result: true };
  });
  if (!removed) return res.status(404).json({ message: 'Lead não encontrado.' });
  res.status(204).end();
}));

export default router;
