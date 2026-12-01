import type { Business, Subscription, User } from '../../src/types';
import { PLAN_NAMES, type SoftwarePlanId } from '../../src/config/planos';
import { whatsappNumber } from '../../src/utils/crm';
import { saoPauloDay } from '../../src/utils/orderStatus';
import { mutateCollection, readCollection } from '../database/repository';
import { plansEnforced, softwarePlan } from './access';
import { emailConfigured, sendEmail } from './email';
import { reportServerError } from './errorReports';
import { codeSender } from './numerosConfirmados';

/**
 * Lembrete de vencimento para o lojista: 3 dias antes e no dia em que acaba o teste grátis ou o plano que não
 * renova sozinho (Pix, ativado à mão ou cartão com a renovação cancelada). Vai pelo WhatsApp do Delivery das Quebradas e
 * por e-mail, com o link para pagar. Cada lembrete sai uma vez só; só com a cobrança dos planos ligada.
 */

const SENT = 'plan-reminders';
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const DAY = 86_400_000;
const CARD_REFERENCE = 'mp-cartao:';

export type Reminder = {
  /** Identifica o lembrete: conta, o que vence, o dia e a etapa (antes ou no dia). */
  id: string;
  userId: string;
  email: string;
  phone?: string;
  subject: string;
  text: string;
};

/** Dias até o vencimento, contados no calendário de Brasília (0 = vence hoje). */
const daysUntil = (iso: string, now: Date) =>
  Math.round((Date.parse(`${saoPauloDay(iso)}T12:00:00Z`) - Date.parse(`${saoPauloDay(now)}T12:00:00Z`)) / DAY);

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Lembretes que devem sair agora (sem os que já saíram). */
export function remindersDue(
  users: User[],
  subscriptions: Subscription[],
  businesses: Business[],
  sentIds: Set<string>,
  now = new Date(),
  appUrl = ''
): Reminder[] {
  const base = appUrl.replace(/\/$/, '');
  const due: Reminder[] = [];
  for (const user of users) {
    if (user.role === 'admin' || user.staffRole || user.teamRole) continue;
    const own = subscriptions.filter((item) => item.userId === user.id);
    const software = softwarePlan(own, user, now.getTime());
    const business = businesses.find((item) => item.userId === user.id);
    const store = business?.name || 'sua loja';
    // Conta sem nome (cadastro antigo) não pode derrubar os lembretes de todo mundo.
    const first = (user.name ?? '').trim().split(/\s+/)[0];
    const hello = first ? `Olá, ${first}!` : 'Olá!';
    let endsAt: string | undefined;
    let what: 'trial' | 'plan';
    if (software.status === 'trial' && software.trialEndsAt) {
      endsAt = software.trialEndsAt;
      what = 'trial';
    } else if (software.status === 'active' && software.subscription?.currentPeriodEndsAt) {
      const sub = software.subscription;
      // Cartão que renova sozinho não precisa de lembrete.
      if (sub.externalReference?.startsWith(CARD_REFERENCE) && !sub.renewalCancelled) continue;
      endsAt = sub.currentPeriodEndsAt;
      what = 'plan';
    } else continue;
    const days = daysUntil(endsAt!, now);
    const stage = days === 0 ? 'hoje' : days >= 1 && days <= 3 ? 'antes' : null;
    if (!stage) continue;
    const id = `${user.id}:${what}:${saoPauloDay(endsAt!)}:${stage}`;
    if (sentIds.has(id)) continue;
    const when = days === 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`;
    const planName = software.plan ? PLAN_NAMES[software.plan as SoftwarePlanId] : '';
    const link = what === 'plan' && software.plan ? `${base}/planos?pagar=${software.plan}` : `${base}/planos`;
    const text =
      what === 'trial'
        ? `${hello} O teste grátis do Delivery das Quebradas da ${store} acaba ${when} (${dayLabel(endsAt!)}). Para continuar recebendo pedidos, escolha um plano: ${link}`
        : `${hello} O plano ${planName} do Delivery das Quebradas da ${store} vence ${when} (${dayLabel(endsAt!)}). Para renovar, é só pagar o Pix pelo link: ${link}`;
    due.push({
      id,
      userId: user.id,
      email: user.email,
      phone: whatsappNumber(business?.ownerWhatsapp || business?.whatsapp || '') || undefined,
      subject: what === 'trial' ? `Seu teste grátis acaba ${when}` : `Seu plano vence ${when}`,
      text
    });
  }
  return due;
}

/** Manda os lembretes devidos agora. Marca como enviado antes de mandar: nunca sai duas vezes. */
export async function sendPlanReminders(now = new Date()) {
  if (!plansEnforced()) return 0;
  // Só em horário comercial de Brasília (9h às 20h): ninguém recebe cobrança de madrugada.
  const hour = Number(
    new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(now)
  );
  if (hour < 9 || hour >= 20) return 0;
  const [users, subscriptions, businesses, sent] = await Promise.all([
    readCollection<User>('users'),
    readCollection<Subscription>('subscriptions'),
    readCollection<Business>('businesses'),
    readCollection<{ id: string; sentAt: string }>(SENT)
  ]);
  const due = remindersDue(
    users,
    subscriptions,
    businesses,
    new Set(sent.map((item) => item.id)),
    now,
    process.env.PUBLIC_APP_URL?.trim() ?? ''
  );
  if (!due.length) return 0;
  const claimed = await mutateCollection<{ id: string; sentAt: string }, Reminder[]>(SENT, (items) => {
    const known = new Set(items.map((item) => item.id));
    const fresh = due.filter((item) => !known.has(item.id));
    if (!fresh.length) return null;
    // Guarda só os últimos 60 dias: lembrete mais antigo não volta a valer.
    const recent = items.filter((item) => now.getTime() - Date.parse(item.sentAt) < 60 * DAY);
    return {
      items: [...recent, ...fresh.map((item) => ({ id: item.id, sentAt: now.toISOString() }))],
      result: fresh
    };
  });
  const send = await codeSender();
  for (const reminder of claimed ?? []) {
    if (send && reminder.phone)
      await send(reminder.phone, reminder.text).catch((error) => reportServerError(error, 'lembrete de plano'));
    if (emailConfigured())
      await sendEmail({
        to: reminder.email,
        subject: reminder.subject,
        text: reminder.text,
        html: `<p style="font-family:inherit">${escapeHtml(reminder.text)}</p>`
      }).catch((error) => reportServerError(error, 'lembrete de plano por e-mail'));
  }
  return claimed?.length ?? 0;
}

const HOUR = 60 * 60 * 1000;
let timer: ReturnType<typeof setInterval> | undefined;

/** De hora em hora confere quem precisa de lembrete (só na nuvem, com a cobrança dos planos ligada). */
export function startPlanReminderWorker() {
  if (timer || process.env.DELIVERYDQ_COMPUTADOR_LOCAL === '1') return false;
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return false;
  const run = () => void sendPlanReminders().catch((error) => reportServerError(error, 'lembretes de plano'));
  run();
  timer = setInterval(run, HOUR);
  timer.unref();
  return true;
}
