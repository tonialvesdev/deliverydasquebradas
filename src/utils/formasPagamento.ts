import type { StorefrontSettings } from '../types';

/**
 * Formas de pagamento que a loja aceita (Configurações → Pagamentos). Valem no cardápio digital (só aparecem as
 * aceitas) e na resposta automática do robô ("aceita cartão?"). Sem nada salvo, a loja aceita as três.
 */

export type PaymentMethod = 'pix' | 'card' | 'cash';

export interface StorePaymentMethods {
  pix: boolean;
  card: boolean;
  cash: boolean;
  /** Detalhe livre: bandeiras, vale-refeição, débito e crédito… */
  note: string;
}

export const DEFAULT_PAYMENT_METHODS: StorePaymentMethods = { pix: true, card: true, cash: true, note: '' };
export const PAYMENT_ORDER: PaymentMethod[] = ['pix', 'card', 'cash'];

export function acceptedPayments(settings: Pick<StorefrontSettings, 'paymentMethods'> | undefined) {
  const saved = settings?.paymentMethods;
  return saved ? { ...DEFAULT_PAYMENT_METHODS, ...saved } : DEFAULT_PAYMENT_METHODS;
}

export const accepts = (settings: Pick<StorefrontSettings, 'paymentMethods'> | undefined, method: PaymentMethod) =>
  acceptedPayments(settings)[method];

/** Aceita só o formato esperado; ao menos uma forma fica ligada. */
export function sanitizePaymentMethods(value: unknown, previous?: StorePaymentMethods): StorePaymentMethods {
  const before = previous ?? DEFAULT_PAYMENT_METHODS;
  if (!value || typeof value !== 'object') return before;
  const input = value as Partial<Record<keyof StorePaymentMethods, unknown>>;
  const flag = (key: PaymentMethod) => (typeof input[key] === 'boolean' ? (input[key] as boolean) : before[key]);
  const next: StorePaymentMethods = {
    pix: flag('pix'),
    card: flag('card'),
    cash: flag('cash'),
    note: typeof input.note === 'string' ? input.note.replace(/\s+/g, ' ').trim().slice(0, 160) : before.note
  };
  if (!next.pix && !next.card && !next.cash) return { ...next, pix: true, card: true, cash: true };
  return next;
}

/** Frase do robô: "Pix, cartão e dinheiro (Visa, Master e VR)". */
export function paymentsSentence(settings: Pick<StorefrontSettings, 'paymentMethods'> | undefined, pixOnline = false) {
  const accepted = acceptedPayments(settings);
  const names = [
    accepted.pix ? (pixOnline ? 'Pix' : 'Pix (na entrega ou na retirada)') : '',
    accepted.card ? 'cartão' : '',
    accepted.cash ? 'dinheiro' : ''
  ].filter(Boolean);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0];
  return accepted.note ? `${list} (${accepted.note})` : list;
}
