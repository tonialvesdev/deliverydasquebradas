import type { StorefrontOrder, WhatsAppMessage } from '../types';
import { cancelReasonLabel } from './cancelamento';

/**
 * Material para o Leo achar o que está gerando reclamação: avaliações baixas com comentário, cancelamentos com o
 * motivo e as conversas que o atendente de IA passou para a equipe. Tudo sem dado pessoal: o nome do cliente,
 * telefones, e-mails e CPF saem do texto antes de ir para a IA. Quando aconteceu (dia da semana e hora), a forma
 * (entrega, retirada) e os itens ficam, porque é aí que os padrões aparecem ("pizza fria às sextas").
 */

const DAY = 86_400_000;
const MAX_LINES = 80;
const TIME_ZONE = 'America/Sao_Paulo';
const weekdayFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, weekday: 'long' });
const hourFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' });

/** "sexta 21h", no horário de São Paulo. */
const saoPaulo = (iso: string) => {
  const date = new Date(iso);
  return `${weekdayFormat.format(date).replace('-feira', '')} ${hourFormat.format(date)}h`;
};

/** Tira o que identifica a pessoa: e-mail, CPF, telefone (8+ dígitos) e as partes do nome do cliente. */
export function anonymize(text: string, names: string[] = []) {
  let clean = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail]')
    .replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '[cpf]')
    .replace(/\+?\(?\d[\d\s().-]{7,}\d/g, '[telefone]');
  for (const name of names)
    for (const part of name.split(/\s+/).filter((word) => word.length >= 3)) {
      const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      clean = clean.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '[cliente]');
    }
  return clean.replace(/\s+/g, ' ').trim();
}

const fulfillmentLabel = (order: StorefrontOrder) =>
  order.fulfillment === 'delivery' ? 'entrega' : order.fulfillment === 'pickup' ? 'retirada' : 'mesa';
const itemsOf = (order: StorefrontOrder) =>
  order.items
    .slice(0, 5)
    .map((item) => item.name)
    .join(', ');

export type ComplaintEvidence = {
  lines: string[];
  counts: { reviews: number; badReviews: number; cancelled: number; handoffs: number; orders: number };
};

export function complaintEvidence(input: {
  orders: StorefrontOrder[];
  messages: WhatsAppMessage[];
  days: number;
  now?: number;
}): ComplaintEvidence {
  const now = input.now ?? Date.now();
  const since = now - input.days * DAY;
  const recent = input.orders.filter((order) => Date.parse(order.createdAt) >= since);
  const names = [...new Set(input.orders.map((order) => order.customerName).filter(Boolean))];
  const lines: string[] = [];

  const reviews = input.orders.filter((order) => order.review && Date.parse(order.review.createdAt) >= since);
  const bad = reviews.filter((order) => order.review!.rating <= 3);
  if (bad.length) {
    lines.push(`Avaliações de 1 a 3 estrelas (${bad.length} de ${reviews.length} avaliações):`);
    for (const order of bad.slice(0, 40)) {
      const comment = order.review!.comment ? ` · "${anonymize(order.review!.comment, names).slice(0, 300)}"` : '';
      lines.push(
        `- nota ${order.review!.rating} · ${saoPaulo(order.createdAt)} · ${fulfillmentLabel(order)} · ${itemsOf(order)}${comment}`
      );
    }
  }

  const cancelled = recent.filter((order) => order.status === 'cancelled');
  if (cancelled.length) {
    const byReason = new Map<string, number>();
    for (const order of cancelled) {
      const reason = order.cancelReason ? cancelReasonLabel(order.cancelReason) : 'sem motivo informado';
      byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
    }
    lines.push(
      `Cancelamentos (${cancelled.length} de ${recent.length} pedidos): ${[...byReason]
        .sort((a, b) => b[1] - a[1])
        .map(([reason, count]) => `${reason} ${count}`)
        .join(', ')}.`
    );
    for (const order of cancelled.slice(0, 15))
      lines.push(`- cancelado · ${saoPaulo(order.createdAt)} · ${fulfillmentLabel(order)} · ${itemsOf(order)}`);
  }

  // Conversas passadas para a equipe: o que o cliente escreveu logo antes (até 3 mensagens).
  const handoffs = input.messages
    .filter((message) => message.bot && message.handoff && Date.parse(message.createdAt) >= since)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (handoffs.length) {
    lines.push(`Conversas do WhatsApp passadas para a equipe (${handoffs.length}):`);
    for (const handoff of handoffs.slice(-20)) {
      const before = input.messages
        .filter(
          (message) =>
            message.direction === 'incoming' &&
            message.from === handoff.to &&
            message.createdAt <= handoff.createdAt &&
            Date.parse(handoff.createdAt) - Date.parse(message.createdAt) < 2 * 3_600_000
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-3)
        .map((message) => anonymize(message.text, [...names, message.contactName ?? '']).slice(0, 200));
      if (before.length) lines.push(`- ${saoPaulo(handoff.createdAt)} · "${before.join(' / ')}"`);
    }
  }

  return {
    lines: lines.slice(0, MAX_LINES),
    counts: {
      reviews: reviews.length,
      badReviews: bad.length,
      cancelled: cancelled.length,
      handoffs: handoffs.length,
      orders: recent.length
    }
  };
}
