import type { CrmCustomer, StorefrontOrder } from '../types';
import { phoneKey, type LifecycleStage } from './crm';

/**
 * Campanhas do CRM: a loja escolhe um segmento (etapa do relacionamento e/ou etiqueta),
 * escreve a mensagem e envia uma a uma pelo WhatsApp da loja. Depois vê quem voltou a pedir.
 */

export type CampaignRecipient = { customerId: string; name: string; phone: string; sentAt?: string };

export interface Campaign {
  id: string;
  businessId: string;
  name: string;
  message: string;
  stages: LifecycleStage[];
  tag?: string;
  couponCode?: string;
  recipients: CampaignRecipient[];
  createdAt: string;
  createdBy: string;
}

export type CampaignResults = { sent: number; ordered: number; revenue: number };

/** Quem marcar o cliente com esta etiqueta fica fora das campanhas. */
export const NO_CAMPAIGN_TAG = 'sem campanhas';
export const MAX_RECIPIENTS = 500;
/** Pedidos até este tempo depois do envio contam como retorno da campanha. */
export const RESULT_WINDOW_DAYS = 15;

export const CAMPAIGN_PRESETS: {
  id: string;
  label: string;
  stages: LifecycleStage[];
  name: string;
  message: string;
}[] = [
  {
    id: 'comeback',
    label: 'Trazer de volta quem sumiu',
    stages: ['at_risk', 'inactive'],
    name: 'Volta pra gente',
    message:
      'Oi, {nome}! Aqui é da {loja}. Faz tempo que você não pede com a gente e sentimos sua falta. Use o cupom {cupom} no próximo pedido: {cardapio}'
  },
  {
    id: 'second',
    label: 'Segundo pedido',
    stages: ['first'],
    name: 'Segundo pedido',
    message:
      'Oi, {nome}! Obrigado por pedir na {loja}. Que tal repetir? Com o cupom {cupom} o próximo sai com desconto: {cardapio}'
  },
  {
    id: 'loyal',
    label: 'Agradecer quem pede sempre',
    stages: ['recurring', 'recovered'],
    name: 'Clientes fiéis',
    message:
      'Oi, {nome}! Você é um dos clientes mais especiais da {loja}. Preparamos um presente: cupom {cupom}. Peça aqui: {cardapio}'
  }
];

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

/** Mensagem pronta para um cliente. Sem cupom, a frase do cupom é tirada com cuidado. */
export function renderCampaignMessage(
  template: string,
  data: { name: string; business: string; coupon?: string; menuUrl?: string }
) {
  let text = template;
  if (!data.coupon) text = text.replace(/[^.!?\n]*\{cupom\}[^.!?:\n]*[.!?:]?/g, ' ');
  return text
    .replace(/\{nome\}/g, firstName(data.name))
    .replace(/\{loja\}/g, data.business)
    .replace(/\{cupom\}/g, data.coupon ?? '')
    .replace(/\{cardapio\}/g, data.menuUrl ?? '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.!?,])/g, '$1')
    .trim();
}

/** Clientes do segmento, com telefone, sem a etiqueta de exclusão. */
export function selectRecipients(customers: CrmCustomer[], filter: { stages: LifecycleStage[]; tag?: string }) {
  const tag = filter.tag?.trim().toLowerCase();
  const seen = new Set<string>();
  return customers.filter((customer) => {
    const key = phoneKey(customer.phone);
    if (key.length < 10 || seen.has(key)) return false;
    const tags = customer.tags.map((item) => item.toLowerCase());
    if (tags.includes(NO_CAMPAIGN_TAG)) return false;
    if (filter.stages.length && !filter.stages.includes(customer.stage)) return false;
    if (tag && !tags.includes(tag)) return false;
    seen.add(key);
    return true;
  });
}

/** Quantos clientes que receberam voltaram a pedir (até 15 dias depois do envio) e quanto gastaram. */
export function campaignResults(campaign: Pick<Campaign, 'recipients'>, orders: StorefrontOrder[]): CampaignResults {
  const sent = campaign.recipients.filter((item) => item.sentAt);
  const byPhone = new Map(sent.map((item) => [phoneKey(item.phone), item.sentAt!]));
  const buyers = new Set<string>();
  let revenue = 0;
  for (const order of orders) {
    if (order.status === 'cancelled' || order.totalPending) continue;
    const key = phoneKey(order.customerPhone ?? '');
    const sentAt = byPhone.get(key);
    if (
      !sentAt ||
      order.createdAt < sentAt ||
      Date.parse(order.createdAt) - Date.parse(sentAt) > RESULT_WINDOW_DAYS * 86_400_000
    )
      continue;
    buyers.add(key);
    revenue += order.total;
  }
  return { sent: sent.length, ordered: buyers.size, revenue: Math.round(revenue * 100) / 100 };
}
