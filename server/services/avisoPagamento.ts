import type { Business, User } from '../../src/types';
import { PLAN_NAMES, type SoftwarePlanId } from '../../src/config/planos';
import { findOne } from '../database/repository';
import { notifyAdmins } from './chamados';
import { reportServerError } from './errorReports';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * Avisa os administradores (WhatsApp do responsável e e-mail, como os chamados) que entrou um pagamento de plano.
 * Em segundo plano: um aviso que falha nunca atrapalha a liberação do plano.
 */
export function notifyPlanPayment(input: {
  userId: string;
  planId: SoftwarePlanId | 'meta_pixel';
  withPixel?: boolean;
  amountCents: number;
  method: 'Pix' | 'cartão';
}) {
  void (async () => {
    const user = await findOne<User>('users', input.userId);
    const business = user?.businessId ? await findOne<Business>('businesses', user.businessId) : undefined;
    const store = business?.name || user?.name || 'Loja';
    const plan = `${PLAN_NAMES[input.planId]}${input.withPixel ? ' + Pixel da Meta' : ''}`;
    const text = [
      `💰 *Pagamento recebido* · ${store}`,
      `${plan}: ${brl(input.amountCents / 100)} no ${input.method}.`,
      user?.email ? `Conta: ${user.email}` : ''
    ]
      .filter(Boolean)
      .join('\n');
    await notifyAdmins(text, `Pagamento recebido: ${store}`);
  })().catch((error) => reportServerError(error, 'aviso de pagamento de plano'));
}
