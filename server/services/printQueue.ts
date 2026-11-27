import type { MenuProduct, OrderSource, PrintJob, PrintSettings, StorefrontOrder } from '../../src/types';
import { categoryMap, itemsOfSector, sanitizeSectors, sectorsInOrder } from '../../src/utils/setoresImpressao';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { publishLiveEvent } from './liveEvents';

/**
 * Fila das comandas automáticas. O servidor na nuvem não enxerga a impressora da loja: ele guarda o trabalho, e o app
 * desktop ligado como "computador de impressão" pega, imprime e devolve o resultado. Cada pedido tem um trabalho só, e
 * a reserva é feita numa transação: com dois computadores ligados, só um imprime.
 */

const JOBS = 'print-jobs';
const SETTINGS = 'print-settings';

/** Sem resposta do computador por este tempo (fechou ou travou), outro pode imprimir. Sai marcada como reimpressão. */
export const CLAIM_MS = 2 * 60_000;
/**
 * Impressora desligada, sem papel ou sem energia: a comanda continua tentando por cerca de meia hora (a cada 15 s,
 * subindo até 1 min) e sai sozinha quando a impressora volta. Depois disso fica "com erro" para imprimir à mão.
 */
export const MAX_ATTEMPTS = 30;
const RETRY_BASE_MS = 15_000;
const RETRY_MAX_MS = 60_000;
const KEEP_DAYS = 7;
/** Quantos trabalhos descartados uma busca atravessa antes de desistir até a próxima volta. */
const MAX_SKIPS = 20;

/** PDV fica de fora por padrão: quem lança o pedido está no balcão e imprime se precisar. */
export const DEFAULT_PRINT_SETTINGS: Pick<PrintSettings, 'enabled' | 'sources'> = {
  // Padrão ligado: pedido do cardápio digital, do PDV, do WhatsApp e do iFood imprime sozinho ao entrar em preparo.
  enabled: true,
  sources: ['whatsapp', 'site', 'ifood', 'pdv']
};
const ALL_SOURCES: OrderSource[] = ['whatsapp', 'site', 'ifood', 'pdv'];

export async function printSettingsFor(businessId: string): Promise<PrintSettings> {
  const [saved] = await readCollectionBy<PrintSettings>(SETTINGS, 'businessId', businessId);
  return saved ?? { ...DEFAULT_PRINT_SETTINGS, id: businessId, businessId, updatedAt: '' };
}

/** Logo da comanda: só imagem embutida (PNG, JPEG ou WebP), até 400 KB. */
const MAX_LOGO_CHARS = 400_000;
export function sanitizeReceiptLogo(value: unknown): string | null {
  if (value === '' || value === null) return '';
  if (typeof value !== 'string' || value.length > MAX_LOGO_CHARS) return null;
  return /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(value) ? value : null;
}

/** Grava a configuração. Devolve null se a logo enviada não for uma imagem aceita. */
export async function savePrintSettings(businessId: string, value: unknown): Promise<PrintSettings | null> {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const chosen = input.sources;
  const sources = Array.isArray(chosen)
    ? ALL_SOURCES.filter((source) => chosen.includes(source))
    : DEFAULT_PRINT_SETTINGS.sources;
  // Sem "logo" no pedido, a logo atual continua; "" tira a logo.
  const current = await printSettingsFor(businessId);
  const logo = input.logo === undefined ? (current.logo ?? '') : sanitizeReceiptLogo(input.logo);
  if (logo === null) return null;
  // Sem "sectors"/"mode" no pedido, fica o que estava.
  const sectors = input.sectors === undefined ? (current.sectors ?? []) : sanitizeSectors(input.sectors);
  const mode = input.mode === undefined ? (current.mode ?? 'single') : input.mode === 'sectors' ? 'sectors' : 'single';
  const saved: PrintSettings = {
    id: businessId,
    businessId,
    enabled: input.enabled === true,
    sources,
    ...(logo ? { logo } : {}),
    mode: mode === 'sectors' && sectors.length ? 'sectors' : 'single',
    sectors,
    fullCopy: input.fullCopy === undefined ? (current.fullCopy ?? true) : input.fullCopy === true,
    updatedAt: new Date().toISOString()
  };
  await mutateCollection<PrintSettings, true>(SETTINGS, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), saved],
    result: true
  }));
  return saved;
}

/** Coloca a comanda na fila quando o pedido entra em preparo. Pix não pago não chega aqui: ele espera em "Novos". */
export async function enqueueOrderPrint(order: StorefrontOrder, now = Date.now()) {
  if (order.status !== 'preparing' || order.printedAt) return false;
  const settings = await printSettingsFor(order.businessId);
  if (!settings.enabled || !settings.sources.includes(order.source ?? 'site')) return false;
  const base: PrintJob = {
    // O id sai do pedido: reabrir, repetir o aviso ou voltar para o preparo nunca cria uma segunda comanda.
    id: `${order.id}:auto`,
    businessId: order.businessId,
    orderId: order.id,
    orderNumber: order.orderNumber,
    ...(order.ticketNumber ? { ticketNumber: order.ticketNumber } : {}),
    status: 'pending',
    attempts: 0,
    reprint: false,
    createdAt: new Date(now).toISOString()
  };
  // Comanda por setor: uma via para cada setor com itens neste pedido (e a completa, se a loja quiser).
  let toAdd = [base];
  if (settings.mode === 'sectors' && settings.sectors?.length) {
    const products = await readCollectionBy<MenuProduct>('menu-products', 'businessId', order.businessId);
    const sectors = sectorsInOrder(order.items, settings.sectors, categoryMap(products));
    toAdd = [
      ...sectors.map((sector) => ({
        ...base,
        id: `${order.id}:auto:${sector.id}`,
        sectorId: sector.id,
        sectorName: sector.name
      })),
      ...(settings.fullCopy !== false || !sectors.length ? [base] : [])
    ];
  }
  const added = await mutateCollection<PrintJob, true>(JOBS, (jobs) => {
    // Já tem comanda deste pedido (qualquer via): não cria de novo.
    if (jobs.some((item) => item.orderId === order.id && item.id.startsWith(`${order.id}:auto`))) return null;
    const limit = now - KEEP_DAYS * 86_400_000;
    return { items: [...jobs.filter((item) => Date.parse(item.createdAt) >= limit), ...toAdd], result: true };
  });
  if (added) publishLiveEvent(order.businessId, 'orders');
  return Boolean(added);
}

const isClaimable = (job: PrintJob, now: number) =>
  (job.status === 'pending' && (job.nextAttemptAt ?? 0) <= now) ||
  (job.status === 'printing' && (job.claimedUntil ?? 0) <= now);

const changeJob = (businessId: string, id: string, change: (job: PrintJob) => PrintJob | null) =>
  mutateCollection<PrintJob, PrintJob>(JOBS, (jobs) => {
    const index = jobs.findIndex((item) => item.id === id && item.businessId === businessId);
    if (index < 0) return null;
    const updated = change(jobs[index]);
    if (!updated) return null;
    const next = [...jobs];
    next[index] = updated;
    return { items: next, result: updated };
  });

async function reserveNext(businessId: string, stationId: string, now: number) {
  return mutateCollection<PrintJob, PrintJob>(JOBS, (jobs) => {
    const candidates = jobs
      .filter((job) => job.businessId === businessId && isClaimable(job, now))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const job = candidates[0];
    if (!job) return null;
    const lost = job.status === 'printing';
    // O computador anterior sumiu e pode ter chegado a imprimir: quem pega de novo avisa que pode ser repetida.
    const reserved: PrintJob = {
      ...job,
      status: lost && job.attempts >= MAX_ATTEMPTS ? 'failed' : 'printing',
      error: lost && job.attempts >= MAX_ATTEMPTS ? 'O computador de impressão não respondeu.' : job.error,
      reprint: job.reprint || lost,
      attempts: job.attempts + (lost && job.attempts >= MAX_ATTEMPTS ? 0 : 1),
      claimedBy: stationId,
      claimedUntil: now + CLAIM_MS,
      nextAttemptAt: undefined
    };
    return { items: jobs.map((item) => (item === job ? reserved : item)), result: reserved };
  });
}

/** Entrega ao computador a próxima comanda, com o pedido como está agora. */
export async function claimNextPrint(businessId: string, stationId: string, now = Date.now()) {
  for (let skipped = 0; skipped < MAX_SKIPS; skipped++) {
    const job = await reserveNext(businessId, stationId, now);
    if (!job) return null;
    if (job.status === 'failed') continue;
    const [order] = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId)).filter(
      (item) => item.id === job.orderId
    );
    // Cancelado antes de imprimir não vai para a cozinha; impresso à mão enquanto esperava não sai de novo.
    // A via de setor é da produção: sai mesmo que a comanda completa já tenha saído.
    if (!order || order.status === 'cancelled' || (order.printedAt && !job.reprint && !job.sectorId)) {
      await changeJob(businessId, job.id, (current) => ({ ...current, status: 'skipped', claimedUntil: undefined }));
      continue;
    }
    if (job.sectorId) {
      const settings = await printSettingsFor(businessId);
      const products = await readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId);
      const items = itemsOfSector(order.items, job.sectorId, settings.sectors ?? [], categoryMap(products));
      // Setor apagado ou sem itens depois de uma edição: sai a comanda completa, para nada ficar sem imprimir.
      if (items.length) return { job, order: { ...order, items } };
    }
    return { job, order };
  }
  return null;
}

export const markOrderPrinted = (businessId: string, orderId: string, now = Date.now()) =>
  mutateCollection<StorefrontOrder, StorefrontOrder>('storefront-orders', (orders) => {
    const index = orders.findIndex((item) => item.id === orderId && item.businessId === businessId);
    if (index < 0) return null;
    const next = [...orders];
    next[index] = { ...orders[index], printedAt: orders[index].printedAt ?? new Date(now).toISOString() };
    return { items: next, result: next[index] };
  });

/**
 * Resultado vindo do computador. "Enviada" quer dizer que o Windows aceitou o trabalho: sem papel, por exemplo, a
 * impressora só descobre depois, por isso o sistema nunca diz ao cliente que a comanda foi impressa.
 */
export async function reportPrintResult(
  businessId: string,
  id: string,
  stationId: string,
  problem: string | null,
  now = Date.now()
) {
  const updated = await changeJob(businessId, id, (job) => {
    // Resposta atrasada de quem perdeu a reserva não vale.
    if (job.status !== 'printing' || job.claimedBy !== stationId) return null;
    if (!problem)
      return {
        ...job,
        status: 'sent',
        error: undefined,
        claimedUntil: undefined,
        sentAt: new Date(now).toISOString()
      };
    const exhausted = job.attempts >= MAX_ATTEMPTS;
    return {
      ...job,
      status: exhausted ? 'failed' : 'pending',
      error: problem.slice(0, 300),
      claimedUntil: undefined,
      nextAttemptAt: exhausted ? undefined : now + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * job.attempts)
    };
  });
  if (!updated) return null;
  if (updated.status === 'sent') await markOrderPrinted(businessId, updated.orderId, now);
  publishLiveEvent(businessId, 'orders');
  return updated;
}

/** "Imprimir de novo" no painel, para uma comanda com erro ou já enviada. Sai marcada como reimpressão, se já saiu antes. */
export async function retryPrint(businessId: string, id: string) {
  const orders = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId);
  const updated = await changeJob(businessId, id, (job) => {
    if (job.status === 'pending' || job.status === 'printing') return null;
    const target = orders.find((item) => item.id === job.orderId);
    return {
      ...job,
      status: 'pending',
      cancelledAt: undefined,
      attempts: 0,
      error: undefined,
      nextAttemptAt: undefined,
      claimedUntil: undefined,
      reprint: job.reprint || job.status === 'sent' || Boolean(target?.printedAt)
    };
  });
  if (updated) publishLiveEvent(businessId, 'orders');
  return updated;
}

/**
 * "Cancelar reimpressão" no painel: enquanto a comanda espera na fila (ou ficou parada em "Imprimindo" porque o
 * computador fechou no meio). A que já tinha saído volta a "Impressa"; a que nunca saiu fica "Não impressa".
 * Com o computador imprimindo de verdade, não dá mais para segurar.
 */
export async function cancelPrint(businessId: string, id: string, now = Date.now()) {
  const updated = await changeJob(businessId, id, (job) => {
    // "Imprimindo" com a reserva vencida: o computador fechou no meio e ninguém está imprimindo agora.
    const parada = job.status === 'printing' && (job.claimedUntil ?? 0) <= now;
    if (job.status !== 'pending' && !parada) return null;
    return {
      ...job,
      status: job.sentAt ? 'sent' : 'skipped',
      error: undefined,
      nextAttemptAt: undefined,
      claimedUntil: undefined,
      cancelledAt: new Date(now).toISOString()
    };
  });
  if (updated) publishLiveEvent(businessId, 'orders');
  return updated;
}

/** Trabalhos recentes, do mais novo para o mais velho, para o painel. */
export async function recentPrintJobs(businessId: string, limit = 30) {
  return (await readCollectionBy<PrintJob>(JOBS, 'businessId', businessId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}
