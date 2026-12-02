import { customerOrderNumber } from '../../src/utils/avisos';
import type {
  Business,
  OpeningHours,
  StorefrontOrder,
  StorefrontOrderStatus,
  StorefrontSettings
} from '../../src/types';
import { cancelReasonLabel } from '../../src/utils/cancelamento';
import { brl } from '../../src/utils/atividades';
import { whatsappNumber } from '../../src/utils/crm';
import { DAY_NAMES, intervals, weekMinute } from '../../src/utils/horario';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { onOrderChange } from './orderHooks';
import { reportServerError } from './errorReports';
import { sendWhatsAppText } from './whatsapp';

/**
 * Dante, o gestor da Equipe de IA, no WhatsApp do responsável pela loja:
 * - o resumo do dia, pouco depois de a loja fechar (pausa de almoço não conta como fechar o dia);
 * - cada pedido cancelado, na hora, com o motivo e o valor.
 * Os números vêm só do sistema (nada inventado por IA): o relatório é o mesmo que a equipe veria no painel.
 */

const STATE = 'owner-reports';
const WEEK = 7 * 24 * 60;
/** Fechou há até isto: manda o resumo. Passou disso (servidor fora do ar), fica para o próximo dia. */
const SEND_WINDOW_MIN = 90;
/** Fecha e reabre em menos de 5 horas: é uma pausa (almoço, tarde), não o fim do dia. */
const BREAK_MIN = 300;
/** Loja sem horário cadastrado: o resumo sai às 23:30. */
const DEFAULT_CLOSE_MIN = 23 * 60 + 30;

type ReportState = { id: string; businessId: string; lastReportAt?: string; lastError?: string; lastSentAt?: string };

const SOURCE: Record<string, string> = {
  site: 'Cardápio digital',
  whatsapp: 'WhatsApp',
  pdv: 'Balcão (PDV)',
  ifood: 'iFood'
};
const STAGE: Record<StorefrontOrderStatus, string> = {
  waiting: 'novo',
  preparing: 'em preparo',
  ready: 'pronto',
  delivery: 'saiu para entrega',
  finished: 'concluído',
  cancelled: 'cancelado'
};

const sourceOf = (order: StorefrontOrder) => SOURCE[order.source ?? 'site'] ?? 'Cardápio digital';
function paymentOf(order: StorefrontOrder) {
  if (order.onlinePayment?.kind === 'pix') return 'Pix online';
  if (order.onlinePayment?.kind === 'point') return 'Maquininha';
  if (order.paymentLabel) return order.paymentLabel;
  return order.payment === 'pix' ? 'Pix' : order.payment === 'card' ? 'Cartão' : 'Dinheiro';
}

const zoned = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
const hourOf = (iso: string) =>
  Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(
      new Date(iso)
    )
  );

/* ---------- quando a loja fechou o dia ---------- */

/**
 * Hora em que a loja fechou o dia, se foi há pouco (até 90 minutos) e não for só uma pausa. Sem horário
 * cadastrado, o dia fecha às 23:30. Devolve null se agora não é hora de mandar o resumo.
 */
export function dayClosedAt(hours: OpeningHours | undefined, now = new Date()): Date | null {
  const current = weekMinute(now);
  const list = hours?.enabled ? intervals(hours) : [];
  if (!hours?.enabled || !list.length) {
    const minuteOfDay = current % 1440;
    if (minuteOfDay < DEFAULT_CLOSE_MIN || minuteOfDay - DEFAULT_CLOSE_MIN > SEND_WINDOW_MIN) return null;
    return new Date(now.getTime() - (minuteOfDay - DEFAULT_CLOSE_MIN) * 60_000);
  }
  const shifted = list.flatMap(({ start, end }) => [-WEEK, 0, WEEK].map((s) => ({ start: start + s, end: end + s })));
  if (shifted.some(({ start, end }) => current >= start && current < end)) return null;
  const lastEnd = Math.max(...shifted.map(({ end }) => end).filter((end) => end <= current));
  if (!Number.isFinite(lastEnd) || current - lastEnd > SEND_WINDOW_MIN) return null;
  const nextStart = Math.min(...shifted.map(({ start }) => start).filter((start) => start > current));
  if (Number.isFinite(nextStart) && nextStart - lastEnd < BREAK_MIN) return null;
  return new Date(now.getTime() - (current - lastEnd) * 60_000);
}

/* ---------- o resumo ---------- */

type Summary = { text: string; orders: number; revenue: number };

const pct = (now: number, before: number) => Math.round(((now - before) / before) * 100);

export function buildDailyReport(
  business: Pick<Business, 'name'>,
  orders: StorefrontOrder[],
  from: Date,
  to: Date,
  lastWeek: StorefrontOrder[] = []
): Summary {
  const inPeriod = (order: StorefrontOrder, start: Date, end: Date) => {
    const at = Date.parse(order.createdAt);
    return at >= start.getTime() && at < end.getTime() && !order.totalPending;
  };
  const period = orders.filter((order) => inPeriod(order, from, to));
  const valid = period.filter((order) => order.status !== 'cancelled');
  const cancelled = period.filter((order) => order.status === 'cancelled');
  const revenue = valid.reduce((sum, order) => sum + order.total, 0);
  const day = DAY_NAMES[new Date(to.getTime() - 3 * 3600_000).getUTCDay()].toLowerCase();
  const lines = [
    `📊 *Resumo do dia · ${business.name}*`,
    `${day}, ${zoned.format(from)} até ${zoned.format(to).slice(-5)}`,
    ''
  ];

  if (!valid.length && !cancelled.length) {
    lines.push('Hoje não entrou nenhum pedido.');
  } else {
    lines.push(`💰 Faturamento: *${brl(revenue)}*`);
    lines.push(`🧾 Pedidos: *${valid.length}*${valid.length ? ` · ticket médio ${brl(revenue / valid.length)}` : ''}`);
    if (cancelled.length)
      lines.push(`❌ Cancelados: ${cancelled.length} (${brl(cancelled.reduce((sum, order) => sum + order.total, 0))})`);

    const group = (key: (order: StorefrontOrder) => string) => {
      const map = new Map<string, { count: number; total: number }>();
      for (const order of valid) {
        const item = map.get(key(order)) ?? { count: 0, total: 0 };
        map.set(key(order), { count: item.count + 1, total: item.total + order.total });
      }
      return [...map.entries()].sort((a, b) => b[1].total - a[1].total);
    };
    if (valid.length) {
      lines.push('', '*Por canal*');
      for (const [name, item] of group(sourceOf)) lines.push(`• ${name}: ${item.count} (${brl(item.total)})`);
      lines.push('', '*Pagamento*');
      for (const [name, item] of group(paymentOf)) lines.push(`• ${name}: ${item.count} (${brl(item.total)})`);

      const products = new Map<string, number>();
      for (const order of valid)
        for (const item of order.items) products.set(item.name, (products.get(item.name) ?? 0) + item.quantity);
      const top = [...products.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (top.length) {
        lines.push('', '*Mais vendidos*');
        top.forEach(([name, quantity], index) => lines.push(`${index + 1}. ${name} · ${quantity}`));
      }

      const hours = new Map<number, number>();
      for (const order of valid) hours.set(hourOf(order.createdAt), (hours.get(hourOf(order.createdAt)) ?? 0) + 1);
      const [peak, peakCount] = [...hours.entries()].sort((a, b) => b[1] - a[1])[0];
      lines.push(
        '',
        `⏰ Horário de pico: ${String(peak).padStart(2, '0')}h (${peakCount} ${peakCount === 1 ? 'pedido' : 'pedidos'})`
      );
    }

    const week = 7 * 24 * 3600_000;
    const before = lastWeek.filter(
      (order) =>
        order.status !== 'cancelled' && inPeriod(order, new Date(from.getTime() - week), new Date(to.getTime() - week))
    );
    const beforeRevenue = before.reduce((sum, order) => sum + order.total, 0);
    if (beforeRevenue > 0) {
      const change = pct(revenue, beforeRevenue);
      lines.push(
        `📈 Comparado com ${day === 'sábado' || day === 'domingo' ? 'o último' : 'a última'} ${day}: ${change >= 0 ? '+' : ''}${change}% no faturamento (${brl(beforeRevenue)}).`
      );
    }
  }
  lines.push('', '— Dante, gestor da sua Equipe de IA · Delivery das Quebradas');
  return { text: lines.join('\n'), orders: valid.length, revenue };
}

/* ---------- envio ---------- */

async function saveState(businessId: string, changes: Partial<ReportState>) {
  await mutateCollection<ReportState, undefined>(STATE, (items) => {
    const found = items.find((item) => item.id === businessId);
    const next = { id: businessId, businessId, ...found, ...changes };
    return {
      items: found ? items.map((item) => (item.id === businessId ? next : item)) : [...items, next],
      result: undefined
    };
  });
}

export async function reportState(businessId: string) {
  return findOne<ReportState>(STATE, businessId);
}

/** Manda o resumo de um período (usado no fechamento e no botão "Enviar teste"). */
export async function sendDailyReport(business: Business, from: Date, to: Date) {
  if (!business.ownerWhatsapp) throw new Error('Confirme o WhatsApp do responsável antes.');
  const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id);
  const summary = buildDailyReport(business, orders, from, to, orders);
  try {
    await sendWhatsAppText(business.id, whatsappNumber(business.ownerWhatsapp), summary.text);
    await saveState(business.id, { lastSentAt: new Date().toISOString(), lastError: undefined });
  } catch (error) {
    await saveState(business.id, { lastError: (error as Error).message });
    throw error;
  }
  return summary;
}

/** Uma volta: manda o resumo das lojas que acabaram de fechar o dia. */
export async function runDailyReports(now = new Date()) {
  const businesses = (await readCollection<Business>('businesses')).filter(
    (business) => business.ownerWhatsapp && business.ownerAlerts?.dailyReport
  );
  if (!businesses.length) return 0;
  const settings = await readCollection<StorefrontSettings>('storefront-settings');
  let sent = 0;
  for (const business of businesses) {
    try {
      const hours = settings.find((item) => item.businessId === business.id)?.openingHours;
      const closedAt = dayClosedAt(hours, now);
      if (!closedAt) continue;
      const state = await reportState(business.id);
      const last = state?.lastReportAt ? Date.parse(state.lastReportAt) : 0;
      if (last >= closedAt.getTime() - 60_000) continue;
      // Marca antes de enviar: se o envio falhar, não fica tentando de minuto em minuto (o erro aparece na Conta).
      await saveState(business.id, { lastReportAt: now.toISOString() });
      const from = new Date(Math.max(last, closedAt.getTime() - 20 * 3600_000));
      await sendDailyReport(business, from, now);
      sent += 1;
    } catch (error) {
      await reportServerError(error, `resumo do dia (${business.name})`);
    }
  }
  return sent;
}

/* ---------- cancelamento ---------- */

export function cancellationText(
  business: Pick<Business, 'name'>,
  order: StorefrontOrder,
  previous: StorefrontOrderStatus
) {
  const refunded =
    order.onlinePayment?.kind === 'pix' && ['paid', 'refund_pending', 'refunded'].includes(order.onlinePayment.status);
  const reason = order.ifood?.cancelledByIfood
    ? 'Cancelado pelo iFood'
    : order.cancelReason
      ? cancelReasonLabel(order.cancelReason)
      : 'Não informado';
  return [
    `❌ *Pedido #${customerOrderNumber(order)} cancelado* · ${business.name}`,
    '',
    `Cliente: ${order.customerName || 'Não informado'}`,
    `Valor: *${brl(order.total)}* · ${paymentOf(order)}${refunded ? ' (devolvido automaticamente ao cliente)' : ''}`,
    `Motivo: ${reason}`,
    `Canal: ${sourceOf(order)} · estava ${STAGE[previous]}`,
    '',
    '— Dante · Delivery das Quebradas'
  ].join('\n');
}

/** Pedido cancelado agora: avisa o responsável. Nunca lança. */
export async function notifyCancellation(order: StorefrontOrder, previous: StorefrontOrderStatus) {
  if (order.status !== 'cancelled' || previous === 'cancelled') return false;
  const business = await findOne<Business>('businesses', order.businessId);
  if (!business?.ownerWhatsapp || !business.ownerAlerts?.cancellations) return false;
  try {
    await sendWhatsAppText(
      business.id,
      whatsappNumber(business.ownerWhatsapp),
      cancellationText(business, order, previous)
    );
    return true;
  } catch (error) {
    await saveState(business.id, { lastError: (error as Error).message });
    await reportServerError(error, `aviso de cancelamento (${business.name})`);
    return false;
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

export function startOwnerReports() {
  onOrderChange(({ order, previousStatus }) => notifyCancellation(order, previousStatus).then(() => undefined));
  if (timer) return;
  timer = setInterval(() => {
    if (running) return;
    running = true;
    runDailyReports()
      .catch((error) => reportServerError(error, 'resumo do dia'))
      .finally(() => {
        running = false;
      });
  }, 60_000);
  timer.unref();
}
