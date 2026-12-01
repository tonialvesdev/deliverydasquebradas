import { randomUUID } from 'node:crypto';
import type { Business, User } from '../../src/types';
import {
  TICKET_CATEGORIES,
  TICKET_STATUS_LABEL,
  type SupportTicket,
  type TicketCategory,
  type TicketStatus
} from '../../src/utils/chamados';
import { whatsappNumber } from '../../src/utils/crm';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { emailConfigured, sendEmail } from './email';
import { reportServerError } from './errorReports';
import { codeSender } from './numerosConfirmados';

/**
 * Chamados de suporte. A equipe Delivery das Quebradas só é avisada quando uma loja ABRE um chamado (não a cada erro do
 * sistema): mensagem no WhatsApp do responsável cadastrado na loja de cada administrador e, se o envio de e-mail
 * estiver configurado, um e-mail. Quando a equipe responde, a loja recebe um aviso no WhatsApp do responsável.
 */

const COLLECTION = 'support-tickets';
/** No máximo 5 chamados por hora por usuário (contra cliques repetidos). */
const MAX_PER_HOUR = 5;

export const listTickets = async () =>
  (await readCollection<SupportTicket>(COLLECTION)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const ticketsOf = async (businessId: string) =>
  (await readCollectionBy<SupportTicket>(COLLECTION, 'businessId', businessId)).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );

export class TicketError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

const categoryLabel = (id: TicketCategory) => TICKET_CATEGORIES.find((item) => item.id === id)?.label ?? id;
const panelUrl = () => (process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '') || '') + '/admin';

/**
 * Mensagem para os administradores do sistema: WhatsApp do responsável cadastrado na loja de cada um e, se o envio
 * de e-mail estiver configurado, e-mail. Usado pelos chamados e pelo monitor do sistema.
 */
export async function notifyAdmins(text: string, subject: string) {
  const admins = (await readCollection<User>('users')).filter((user) => user.role === 'admin');
  for (const admin of admins) {
    const business = admin.businessId ? await findOne<Business>('businesses', admin.businessId) : undefined;
    const phone = whatsappNumber(business?.ownerWhatsapp ?? '');
    if (phone) {
      const send = await codeSender(business?.id);
      if (send) await send(phone, text).catch((error) => reportServerError(error, `aviso à equipe: ${subject}`));
    }
    if (emailConfigured())
      await sendEmail({
        to: admin.email,
        subject,
        text,
        html: `<pre style="font-family:inherit;white-space:pre-wrap">${text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</pre>`
      }).catch((error) => reportServerError(error, `e-mail à equipe: ${subject}`));
  }
}

/** Avisa a equipe (administradores) que uma loja abriu um chamado. Nunca derruba a abertura do chamado. */
async function notifyTeam(ticket: SupportTicket) {
  const text = [
    `🆘 *Chamado #${ticket.number}* · ${ticket.businessName}`,
    `${categoryLabel(ticket.category)}: ${ticket.subject}`,
    '',
    ticket.messages[0]?.text.slice(0, 600) ?? '',
    '',
    `Responder: ${panelUrl()}`
  ].join('\n');
  await notifyAdmins(text, `Chamado #${ticket.number} · ${ticket.businessName}: ${ticket.subject}`);
}

/** Avisa a loja que a equipe respondeu (WhatsApp do responsável, se confirmado). */
async function notifyStore(ticket: SupportTicket, reply: string) {
  const business = await findOne<Business>('businesses', ticket.businessId);
  const phone = whatsappNumber(business?.ownerWhatsapp ?? '');
  if (!business || !phone) return;
  const send = await codeSender(business.id);
  if (!send) return;
  await send(
    phone,
    `💬 A equipe Delivery das Quebradas respondeu o seu chamado #${ticket.number} (${ticket.subject}):\n\n${reply.slice(0, 600)}\n\nVeja e responda no sistema, em Suporte.`
  ).catch((error) => reportServerError(error, `aviso da resposta do chamado ${ticket.number}`));
}

/** A loja abre um chamado. */
export async function openTicket(
  user: User,
  business: Business,
  input: { category: TicketCategory; subject: string; message: string },
  context: SupportTicket['context'],
  now = new Date()
) {
  const at = now.toISOString();
  const created = await mutateCollection<SupportTicket, SupportTicket | 'limit'>(COLLECTION, (items) => {
    const recent = items.filter(
      (item) => item.userId === user.id && now.getTime() - Date.parse(item.createdAt) < 3_600_000
    );
    if (recent.length >= MAX_PER_HOUR) return { items, result: 'limit' };
    const ticket: SupportTicket = {
      id: randomUUID(),
      number: items.reduce((max, item) => Math.max(max, item.number), 0) + 1,
      businessId: business.id,
      businessName: business.name,
      userId: user.id,
      userName: user.name,
      category: input.category,
      subject: input.subject,
      status: 'open',
      messages: [{ id: randomUUID(), from: 'store', authorName: user.name, text: input.message, at }],
      context,
      createdAt: at,
      updatedAt: at
    };
    return { items: [...items, ticket], result: ticket };
  });
  if (created === 'limit') throw new TicketError('Muitos chamados em pouco tempo. Aguarde um pouco.', 429);
  if (!created) throw new TicketError('Não foi possível abrir o chamado.', 500);
  void notifyTeam(created).catch((error) => reportServerError(error, `aviso do chamado ${created.number}`));
  return created;
}

/** Nova mensagem no chamado: da loja (reabre se estava resolvido) ou da equipe (avisa a loja). */
export async function addTicketMessage(
  ticketId: string,
  from: 'store' | 'team',
  author: User,
  text: string,
  businessId?: string,
  now = new Date()
) {
  const updated = await mutateCollection<SupportTicket, SupportTicket>(COLLECTION, (items) => {
    const index = items.findIndex((item) => item.id === ticketId && (!businessId || item.businessId === businessId));
    if (index < 0) return null;
    const current = items[index];
    const next: SupportTicket = {
      ...current,
      messages: [
        ...current.messages,
        {
          id: randomUUID(),
          from,
          authorName: from === 'team' ? `${author.name.split(' ')[0]} (Delivery das Quebradas)` : author.name,
          text,
          at: now.toISOString()
        }
      ],
      status:
        from === 'store' && current.status === 'resolved'
          ? 'open'
          : from === 'team' && current.status === 'open'
            ? 'in_progress'
            : current.status,
      unreadByStore: from === 'team' ? true : current.unreadByStore,
      updatedAt: now.toISOString()
    };
    const list = [...items];
    list[index] = next;
    return { items: list, result: next };
  });
  if (!updated) throw new TicketError('Chamado não encontrado.', 404);
  if (from === 'team') void notifyStore(updated, text);
  return updated;
}

export async function setTicketStatus(ticketId: string, status: TicketStatus) {
  if (!(status in TICKET_STATUS_LABEL)) throw new TicketError('Situação inválida.');
  const updated = await mutateCollection<SupportTicket, SupportTicket>(COLLECTION, (items) => {
    const index = items.findIndex((item) => item.id === ticketId);
    if (index < 0) return null;
    const list = [...items];
    list[index] = { ...items[index], status, updatedAt: new Date().toISOString() };
    return { items: list, result: list[index] };
  });
  if (!updated) throw new TicketError('Chamado não encontrado.', 404);
  return updated;
}

/** A loja abriu o chamado: some o "resposta nova". */
export async function markTicketSeen(ticketId: string, businessId: string) {
  await mutateCollection<SupportTicket, true>(COLLECTION, (items) => {
    const index = items.findIndex((item) => item.id === ticketId && item.businessId === businessId);
    if (index < 0 || !items[index].unreadByStore) return null;
    const list = [...items];
    list[index] = { ...items[index], unreadByStore: undefined };
    return { items: list, result: true };
  });
}
