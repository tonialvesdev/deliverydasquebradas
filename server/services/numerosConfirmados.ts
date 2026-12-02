import { whatsappNumber } from '../../src/utils/crm';

/**
 * Telefones e códigos por mensagem. O Delivery das Quebradas não usa WhatsApp: nenhum código sai por mensagem
 * (a verificação em duas etapas fica com o aplicativo autenticador) e o telefone da loja é editado direto na Conta.
 * As funções continuam aqui para quem as chama receber sempre a mesma resposta: "não há como mandar".
 */

/** Número com DDD (e 55 do Brasil) ou null. */
export function normalizePhone(value: unknown) {
  if (typeof value !== 'string') return null;
  const digits = whatsappNumber(value.trim().replace(/^\+/, ''));
  return digits.length >= 12 && digits.length <= 15 ? digits : null;
}

/** Quem manda códigos por mensagem: ninguém (sem WhatsApp no sistema). */
export async function codeSender(
  _businessId?: string
): Promise<((phone: string, text: string) => Promise<string>) | null> {
  return null;
}

export const NO_SENDER_MESSAGE = 'O envio de código por mensagem não está disponível. Use o aplicativo autenticador.';

/** O telefone da loja não fica travado: muda direto na Conta. */
export function storePhoneLocked(_business: unknown, _nextWhatsapp: unknown) {
  return false;
}
