import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Business } from '../../src/types';
import { phoneKey, whatsappNumber } from '../../src/utils/crm';
import { deriveSecretKey } from '../auth/session';
import { findOne, mutateCollection } from '../database/repository';
import { codeSender } from './numerosConfirmados';

/**
 * Cashback só para o dono do número: no cardápio, o saldo aparece e pode ser usado depois que o cliente confirma
 * o WhatsApp com um código de 6 dígitos (mandado pelo WhatsApp conectado da loja). A confirmação vira um passe
 * assinado que vale 2 horas para aquele número naquela loja. Sem o passe, ninguém vê nem gasta o saldo de outra
 * pessoa só por saber o telefone dela.
 */

type CashbackCode = {
  id: string;
  businessId: string;
  phone: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  sentAt: string;
  sends: string[];
};

const COLLECTION = 'cashback-codes';
export const CASHBACK_CODE_TTL_MS = 10 * 60_000;
export const CASHBACK_RESEND_AFTER_MS = 60_000;
export const CASHBACK_PASS_TTL_MS = 2 * 3_600_000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export class CashbackCodeError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

const key = () => deriveSecretKey('cashback-passe');
const hashCode = (id: string, code: string) => createHash('sha256').update(key()).update(`${id}:${code}`).digest('hex');
const signPass = (businessId: string, phone: string, expires: number) =>
  createHmac('sha256', key())
    .update(`${businessId}:${phoneKey(phone)}:${expires}`)
    .digest('base64url');

/** Número com DDD (e 55) ou vazio. */
function normalize(raw: unknown) {
  const phone = whatsappNumber(typeof raw === 'string' ? raw : '');
  return phone.length >= 12 && phone.length <= 13 ? phone : '';
}

/** A loja consegue mandar o código (WhatsApp conectado)? */
export async function cashbackCodeAvailable(businessId: string) {
  return Boolean(await codeSender(businessId));
}

/** Manda o código para o WhatsApp informado no checkout. */
export async function requestCashbackCode(business: Business, rawPhone: unknown, now = Date.now()) {
  const phone = normalize(rawPhone);
  if (!phone) throw new CashbackCodeError('Informe o seu WhatsApp com DDD.');
  const send = await codeSender(business.id);
  if (!send)
    throw new CashbackCodeError(
      'Esta loja ainda não confirma o cashback pelo WhatsApp. Use o seu saldo pedindo direto na loja.',
      409
    );
  const id = `${business.id}:${phoneKey(phone)}`;
  const previous = await findOne<CashbackCode>(COLLECTION, id);
  const recent = (previous?.sends ?? []).filter((sent) => now - Date.parse(sent) < 3_600_000);
  if (previous && now - Date.parse(previous.sentAt) < CASHBACK_RESEND_AFTER_MS) {
    const wait = Math.ceil((CASHBACK_RESEND_AFTER_MS - (now - Date.parse(previous.sentAt))) / 1000);
    throw new CashbackCodeError(`Aguarde ${wait} segundos para pedir outro código.`, 429);
  }
  if (recent.length >= MAX_SENDS_PER_HOUR)
    throw new CashbackCodeError('Muitos códigos pedidos. Tente de novo daqui a uma hora.', 429);

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const sentAt = new Date(now).toISOString();
  await send(
    phone,
    `*${code}* é o seu código para usar o cashback na ${business.name}. Vale por 10 minutos. Não passe este código para ninguém.`
  );
  const record: CashbackCode = {
    id,
    businessId: business.id,
    phone,
    codeHash: hashCode(id, code),
    expiresAt: new Date(now + CASHBACK_CODE_TTL_MS).toISOString(),
    attempts: 0,
    sentAt,
    sends: [...recent, sentAt]
  };
  await mutateCollection<CashbackCode, true>(COLLECTION, (items) => ({
    items: [...items.filter((item) => item.id !== id && Date.parse(item.expiresAt) > now - 3_600_000), record],
    result: true
  }));
  return { resendAfterMs: CASHBACK_RESEND_AFTER_MS };
}

/** Confere o código. Certo: devolve o passe (vale 2 horas para este número nesta loja). */
export async function confirmCashbackCode(businessId: string, rawPhone: unknown, rawCode: unknown, now = Date.now()) {
  const phone = normalize(rawPhone);
  const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '') : '';
  if (!phone) throw new CashbackCodeError('Informe o seu WhatsApp com DDD.');
  const id = `${businessId}:${phoneKey(phone)}`;
  // A tentativa conta antes da comparação: chutes em paralelo não passam do limite.
  const checked = await mutateCollection<CashbackCode, CashbackCode | 'none' | 'expired' | 'blocked'>(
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
  if (!checked || checked === 'none') throw new CashbackCodeError('Peça um código primeiro.', 404);
  if (checked === 'expired') throw new CashbackCodeError('O código venceu. Peça outro.', 410);
  if (checked === 'blocked') throw new CashbackCodeError('Tentativas demais. Peça outro código.', 429);
  const expected = Buffer.from(checked.codeHash, 'hex');
  const received = Buffer.from(hashCode(id, code), 'hex');
  if (code.length !== 6 || !timingSafeEqual(expected, received)) {
    const left = MAX_ATTEMPTS - checked.attempts;
    throw new CashbackCodeError(
      left > 0
        ? `Código errado. ${left === 1 ? 'Resta 1 tentativa' : `Restam ${left} tentativas`}.`
        : 'Código errado. Peça outro código.'
    );
  }
  await mutateCollection<CashbackCode, true>(COLLECTION, (items) => ({
    items: items.filter((item) => item.id !== id),
    result: true
  }));
  const expires = now + CASHBACK_PASS_TTL_MS;
  return { pass: `${expires}.${signPass(businessId, phone, expires)}`, expiresAt: new Date(expires).toISOString() };
}

/** O passe vale para este número nesta loja e ainda não venceu? */
export function cashbackPassValid(businessId: string, rawPhone: unknown, pass: unknown, now = Date.now()) {
  const phone = typeof rawPhone === 'string' ? rawPhone : '';
  if (typeof pass !== 'string' || !phoneKey(phone)) return false;
  const [expiresText, signature] = pass.split('.');
  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires <= now || !signature) return false;
  const expected = Buffer.from(signPass(businessId, phone, expires));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
