import type { StorefrontOrder, StorefrontSettings } from '../../src/types';
import type { CashSession } from '../../src/utils/caixa';
import { readCollectionBy } from '../database/repository';

/**
 * Número da comanda, separado do número do pedido (que é único e identifica o pedido no sistema).
 * - Contínuo (padrão): a comanda usa o número do pedido.
 * - Recomeça todo dia: começa do 1 quando o caixa abre e sobe até o caixa fechar; sem caixa aberto, recomeça à
 *   meia-noite (horário de São Paulo).
 */

/** Início do dia em São Paulo (sem horário de verão desde 2019: UTC-3). */
export function startOfSaoPauloDay(now: Date) {
  const day = now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  return new Date(`${day}T00:00:00-03:00`).toISOString();
}

/** Desde quando a numeração da comanda conta; null quando ela é contínua. */
export function ticketPeriodStart(
  settings: Pick<StorefrontSettings, 'ticketNumbering'> | undefined,
  openCash: Pick<CashSession, 'openedAt'> | undefined,
  now = new Date()
): string | null {
  if (settings?.ticketNumbering !== 'daily') return null;
  return openCash ? openCash.openedAt : startOfSaoPauloDay(now);
}

/** Lê a configuração e o caixa aberto da loja (antes de gravar o pedido). */
export async function ticketPeriodFor(businessId: string, now = new Date()) {
  const [settings] = await readCollectionBy<StorefrontSettings>('storefront-settings', 'businessId', businessId);
  if (settings?.ticketNumbering !== 'daily') return null;
  const open = (await readCollectionBy<CashSession>('cash-sessions', 'businessId', businessId)).find(
    (session) => !session.closedAt
  );
  return ticketPeriodStart(settings, open, now);
}

/** Próximo número da comanda no período (1, 2, 3…); undefined na numeração contínua. */
export function nextTicketNumber(orders: StorefrontOrder[], businessId: string, since: string | null) {
  if (!since) return undefined;
  let last = 0;
  for (const order of orders)
    if (order.businessId === businessId && order.ticketNumber && order.createdAt >= since)
      last = Math.max(last, order.ticketNumber);
  return last + 1;
}
