/**
 * Regras do CRM usadas pelo servidor e pelas telas: etapa do cliente no
 * relacionamento, contato dos leads e link do WhatsApp.
 */

export type LifecycleStage = 'first' | 'recurring' | 'recovered' | 'at_risk' | 'inactive';
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'won' | 'lost';

/** Sem pedir há mais que isto, o cliente entra "em risco". */
export const AT_RISK_AFTER_DAYS = 30;
/** Sem pedir há mais que isto, o cliente é "inativo"; voltar depois disso é "recuperado". */
export const INACTIVE_AFTER_DAYS = 60;

const DAY = 86_400_000;

export const LIFECYCLE_LABEL: Record<LifecycleStage, string> = {
  first: 'Primeiro pedido',
  recurring: 'Recorrente',
  recovered: 'Recuperado',
  at_risk: 'Em risco',
  inactive: 'Inativo'
};

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: 'Novo',
  contacted: 'Em contato',
  qualified: 'Qualificado',
  won: 'Ganhou',
  lost: 'Perdeu'
};

/**
 * Etapa do cliente a partir das datas dos pedidos que valem (ordem crescente).
 * Ativo (pediu nos últimos 30 dias): primeiro pedido, recorrente, ou recuperado
 * se ficou mais de 60 dias sem pedir antes do último pedido.
 */
export function lifecycleStage(
  orderDates: string[],
  now = new Date()
): { stage: LifecycleStage; daysSinceLast: number } {
  const times = orderDates
    .map((value) => Date.parse(value))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!times.length) return { stage: 'inactive', daysSinceLast: Infinity };
  const last = times[times.length - 1];
  const daysSinceLast = Math.max(0, Math.floor((now.getTime() - last) / DAY));
  if (daysSinceLast > INACTIVE_AFTER_DAYS) return { stage: 'inactive', daysSinceLast };
  if (daysSinceLast > AT_RISK_AFTER_DAYS) return { stage: 'at_risk', daysSinceLast };
  if (times.length === 1) return { stage: 'first', daysSinceLast };
  const gapBeforeLast = (last - times[times.length - 2]) / DAY;
  return { stage: gapBeforeLast > INACTIVE_AFTER_DAYS ? 'recovered' : 'recurring', daysSinceLast };
}

export const phoneDigits = (phone: string) => phone.replace(/\D/g, '');

/**
 * Chave para comparar telefones: só números e sem o 55 do Brasil. "+55 21 98888-1111"
 * (WhatsApp, anúncios) e "(21) 98888-1111" (PDV) são a mesma pessoa.
 */
export function phoneKey(phone: string) {
  const digits = phoneDigits(phone);
  return digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits;
}

/** "hoje", "ontem", "há 5 dias". */
export function daysAgoText(days: number | null) {
  if (days === null || !Number.isFinite(days)) return 'sem pedidos';
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

const INTEREST_WORDS = [
  'cardapio',
  'menu',
  'pedido',
  'pedir',
  'encomenda',
  'encomendar',
  'preco',
  'precos',
  'valor',
  'valores',
  'quanto custa',
  'quanto fica',
  'quanto e',
  'quanto sai',
  'quanto ta',
  'quanto esta',
  'entrega',
  'entregam',
  'entregar',
  'delivery',
  'frete',
  'taxa de entrega',
  'retirada',
  'retirar',
  'buscar ai',
  'horario',
  'aberto',
  'aberta',
  'abre',
  'abrem',
  'funcionando',
  'pix',
  'cartao',
  'promocao',
  'promo',
  'combo',
  'sabor',
  'sabores',
  'tamanho',
  'disponivel',
  'tem como',
  'voces tem',
  'vcs tem',
  'vc tem',
  'quero',
  'gostaria',
  'reserva',
  'reservar',
  'orcamento'
];
const INTEREST_PATTERN = new RegExp(`\\b(${INTEREST_WORDS.join('|')})\\b`);

/**
 * A mensagem parece de quem quer comprar (pergunta de cardápio, preço, entrega, horário...)?
 * Áudios, imagens, figurinhas, links e conversa pessoal ficam de fora das sugestões do funil.
 */
export function looksLikePurchaseInterest(text: string) {
  const normalized = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/https?:\/\//.test(normalized)) return false;
  return INTEREST_PATTERN.test(normalized);
}

export const daysSince = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(iso)) / DAY));

/** Link que abre a conversa no WhatsApp (grátis, sem API). Números sem DDI recebem o 55 do Brasil. */
export function whatsappLink(phone: string, message = '') {
  const number = whatsappNumber(phone);
  if (!number) return '';
  return `https://wa.me/${number}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

/** Número no formato do WhatsApp (com DDI), ou '' se não der para usar. */
export function whatsappNumber(phone: string) {
  const digits = phoneDigits(phone);
  if (digits.length < 10) return '';
  return digits.length <= 11 ? `55${digits}` : digits;
}

const pick = (fields: Record<string, string>, names: string[]) => {
  const entries = Object.entries(fields).map(
    ([key, value]) => [key.toLowerCase().replace(/[\s-]+/g, '_'), value] as const
  );
  for (const name of names) {
    const found = entries.find(([key]) => key === name);
    if (found && found[1].trim()) return found[1].trim();
  }
  return '';
};

/** Nome, telefone e e-mail de um lead dos formulários da Meta (os nomes dos campos variam). */
export function metaLeadContact(fields: Record<string, string>) {
  const name =
    pick(fields, ['full_name', 'nome_completo', 'nome', 'name']) ||
    [pick(fields, ['first_name', 'primeiro_nome']), pick(fields, ['last_name', 'sobrenome'])].filter(Boolean).join(' ');
  return {
    name: name || 'Lead sem nome',
    phone: pick(fields, ['phone_number', 'telefone', 'celular', 'whatsapp', 'phone']),
    email: pick(fields, ['email', 'e_mail'])
  };
}

/** Etiquetas do cliente: até 10, sem repetir, até 24 caracteres cada. */
export function cleanTags(value: unknown) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
    const key = tag.toLocaleLowerCase('pt-BR');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length === 10) break;
  }
  return tags;
}
