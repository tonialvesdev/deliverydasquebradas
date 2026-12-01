import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { Business } from '../../src/types';
import { whatsappNumber } from '../../src/utils/crm';
import { findOne, mutateCollection } from '../database/repository';
import { getConnectionForBusiness, sendWhatsAppText } from './whatsapp';

/**
 * Números da loja que ficam travados: o WhatsApp da loja e o do responsável só mudam com um código de 6 dígitos
 * mandado pelo WhatsApp para o número novo. Quem não tem o celular na mão não troca o número.
 *
 * O código sai pelo WhatsApp do Delivery das Quebradas (a loja indicada em DELIVERYDQ_VERIFICADOR_LOJA) ou, sem ele,
 * pelo WhatsApp conectado da própria loja.
 */
export type PhoneKind = 'store' | 'owner';

type Verification = {
  id: string;
  businessId: string;
  kind: PhoneKind;
  phone: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  sentAt: string;
  /** Envios na última hora (limite contra abuso). */
  sends: string[];
};

const COLLECTION = 'phone-verifications';
export const CODE_TTL_MS = 10 * 60_000;
export const RESEND_AFTER_MS = 60_000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export class PhoneError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

const LABEL: Record<PhoneKind, string> = { store: 'WhatsApp da loja', owner: 'WhatsApp do responsável' };

const hash = (id: string, code: string) =>
  createHash('sha256')
    .update(`${process.env.SESSION_SECRET ?? ''}:${id}:${code}`)
    .digest('hex');

/** "5521970316482" → "(21) 97031-6482"; número de fora fica "+351…". */
export function formatPhone(digits: string) {
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    return `(${ddd}) ${rest.slice(0, -4)}-${rest.slice(-4)}`;
  }
  return `+${digits}`;
}

/** Número com DDD (e 55 do Brasil) ou null. */
export function normalizePhone(value: unknown) {
  if (typeof value !== 'string') return null;
  const digits = whatsappNumber(value.trim().replace(/^\+/, ''));
  return digits.length >= 12 && digits.length <= 15 ? digits : null;
}

const currentDigits = (business: Business, kind: PhoneKind) =>
  whatsappNumber((kind === 'store' ? business.whatsapp : business.ownerWhatsapp) ?? '');

/** Quem envia o código: o WhatsApp do Delivery das Quebradas, se estiver conectado; senão o da própria loja. */
async function senderFor(businessId?: string) {
  const platform = process.env.DELIVERYDQ_VERIFICADOR_LOJA?.trim();
  if (platform && (await getConnectionForBusiness(platform))) return platform;
  if (businessId && (await getConnectionForBusiness(businessId))) return businessId;
  return null;
}

/** Função que manda um código pelo WhatsApp (do Delivery das Quebradas ou da loja), ou null se nenhum estiver conectado. */
export async function codeSender(businessId?: string) {
  const sender = await senderFor(businessId);
  return sender ? (phone: string, text: string) => sendWhatsAppText(sender, phone, text) : null;
}

export const NO_SENDER_MESSAGE =
  'O WhatsApp da loja não está conectado ao sistema. Na tela WhatsApp do menu, toque em "Gerar QR Code" e leia com o celular (a aba WhatsApp de cima do app não conta: ela é só para conversar).';

/** Gera e envia o código para o número novo. Devolve até quando ele vale. */
export async function requestPhoneCode(business: Business, kind: PhoneKind, rawPhone: unknown, now = Date.now()) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new PhoneError('Informe um número de WhatsApp válido, com DDD.');
  if (phone === currentDigits(business, kind) && (kind === 'store' ? business.whatsappVerifiedAt : true))
    throw new PhoneError('Este já é o número confirmado.');
  const id = `${business.id}:${kind}`;
  const previous = await findOne<Verification>(COLLECTION, id);
  const recentSends = (previous?.sends ?? []).filter((sent) => now - Date.parse(sent) < 60 * 60_000);
  if (previous && now - Date.parse(previous.sentAt) < RESEND_AFTER_MS) {
    const wait = Math.ceil((RESEND_AFTER_MS - (now - Date.parse(previous.sentAt))) / 1000);
    throw new PhoneError(`Aguarde ${wait} segundos para pedir outro código.`, 429);
  }
  if (recentSends.length >= MAX_SENDS_PER_HOUR)
    throw new PhoneError('Muitos códigos pedidos. Tente de novo daqui a uma hora.', 429);

  const sender = await senderFor(business.id);
  if (!sender) throw new PhoneError(NO_SENDER_MESSAGE, 409);

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const sentAt = new Date(now).toISOString();
  await sendWhatsAppText(
    sender,
    phone,
    `*${code}* é o seu código do Delivery das Quebradas.\n\nEle confirma este número como ${LABEL[kind]} de ${business.name}. Vale por 10 minutos. Não passe este código para ninguém.`
  );
  const record: Verification = {
    id,
    businessId: business.id,
    kind,
    phone,
    codeHash: hash(id, code),
    expiresAt: new Date(now + CODE_TTL_MS).toISOString(),
    attempts: 0,
    sentAt,
    sends: [...recentSends, sentAt]
  };
  await mutateCollection<Verification, undefined>(COLLECTION, (items) => ({
    items: [...items.filter((item) => item.id !== id), record],
    result: undefined
  }));
  return { expiresAt: record.expiresAt, phone: formatPhone(phone), resendAfterMs: RESEND_AFTER_MS };
}

/** Confere o código. Certo: grava o número na loja e devolve a loja atualizada. */
export async function confirmPhoneCode(business: Business, kind: PhoneKind, rawCode: unknown, now = Date.now()) {
  const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
  const id = `${business.id}:${kind}`;
  // Conta a tentativa antes de comparar: chutes em paralelo não passam do limite.
  const checked = await mutateCollection<Verification, Verification | 'none' | 'expired' | 'blocked'>(
    COLLECTION,
    (items) => {
      const found = items.find((item) => item.id === id);
      if (!found) return { items, result: 'none' };
      if (Date.parse(found.expiresAt) <= now) return { items, result: 'expired' };
      if (found.attempts >= MAX_ATTEMPTS) return { items, result: 'blocked' };
      const next = { ...found, attempts: found.attempts + 1 };
      return { items: items.map((item) => (item.id === id ? next : item)), result: next };
    }
  );
  if (!checked || checked === 'none') throw new PhoneError('Peça um código primeiro.', 404);
  if (checked === 'expired') throw new PhoneError('O código venceu. Peça outro.', 410);
  if (checked === 'blocked') throw new PhoneError('Tentativas demais. Peça outro código.', 429);
  const expected = Buffer.from(checked.codeHash, 'hex');
  const received = Buffer.from(hash(id, code), 'hex');
  if (code.length !== 6 || !timingSafeEqual(expected, received)) {
    const left = MAX_ATTEMPTS - checked.attempts;
    throw new PhoneError(
      left > 0
        ? `Código errado. ${left === 1 ? 'Resta 1 tentativa' : `Restam ${left} tentativas`}.`
        : 'Código errado. Peça outro código.'
    );
  }

  const nowIso = new Date(now).toISOString();
  const changes: Partial<Business> =
    kind === 'store'
      ? { whatsapp: formatPhone(checked.phone), whatsappVerifiedAt: nowIso }
      : {
          ownerWhatsapp: formatPhone(checked.phone),
          ownerWhatsappVerifiedAt: nowIso,
          ownerAlerts: business.ownerAlerts ?? { dailyReport: true, cancellations: true }
        };
  const updated = await mutateCollection<Business, Business | null>('businesses', (items) => {
    const index = items.findIndex((item) => item.id === business.id);
    if (index < 0) return null;
    const next = [...items];
    next[index] = { ...items[index], ...changes, updatedAt: nowIso };
    return { items: next, result: next[index] };
  });
  await mutateCollection<Verification, undefined>(COLLECTION, (items) => ({
    items: items.filter((item) => item.id !== id),
    result: undefined
  }));
  if (!updated) throw new PhoneError('Estabelecimento não encontrado.', 404);
  return updated;
}

/** O WhatsApp da loja confirmado só muda pelo código: a edição comum não pode trocá-lo. */
export function storePhoneLocked(business: Business, nextWhatsapp: unknown) {
  if (!business.whatsappVerifiedAt || typeof nextWhatsapp !== 'string') return false;
  return whatsappNumber(nextWhatsapp) !== whatsappNumber(business.whatsapp);
}
