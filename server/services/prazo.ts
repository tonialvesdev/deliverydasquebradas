import type { StorefrontOrder, StorefrontSettings } from '../../src/types';
import { kitchenLoad, liveEstimate, rushPaused, shouldPauseForRush, type LiveEstimate } from '../../src/utils/prazo';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { reportServerError } from './errorReports';
import { pauseIfoodUntil, resumeIfood } from './ifood/service';
import { publishLiveEvent } from './liveEvents';
import { onOrderChange } from './orderHooks';

/**
 * Prazo calculado pela fila da cozinha e freio automático (regras em src/utils/prazo.ts).
 * O freio pausa a loja no cardápio digital e no iFood quando o prazo de entrega chega ao limite escolhido pela loja,
 * e a pausa acaba sozinha no fim do período (o iFood também reabre sozinho, mesmo com este servidor fora do ar).
 */

const SETTINGS = 'storefront-settings';
const ORDERS = 'storefront-orders';

/** Prazo de agora para a loja. Com o cálculo desligado, devolve o prazo fixo. */
export async function estimateFor(
  businessId: string,
  settings: Pick<StorefrontSettings, 'estimatedDeliveryMinutes' | 'estimatedPickupMinutes' | 'rush'>,
  now = Date.now()
): Promise<LiveEstimate> {
  if (!settings.rush?.enabled) return liveEstimate(settings, 0);
  const orders = await readCollectionBy<StorefrontOrder>(ORDERS, 'businessId', businessId);
  return liveEstimate(settings, kitchenLoad(orders, now));
}

/** Configurações com o prazo de agora no lugar do fixo (para o cardápio e o atendente de IA). */
export async function withLiveEstimate<T extends StorefrontSettings>(businessId: string, settings: T): Promise<T> {
  if (!settings.rush?.enabled) return settings;
  const estimate = await estimateFor(businessId, settings);
  return {
    ...settings,
    estimatedDeliveryMinutes: estimate.delivery,
    estimatedPickupMinutes: estimate.pickup
  };
}

const saveRushPause = (businessId: string, change: (current: StorefrontSettings) => StorefrontSettings | null) =>
  mutateCollection<StorefrontSettings, StorefrontSettings>(SETTINGS, (items) => {
    const index = items.findIndex((item) => item.businessId === businessId);
    if (index < 0) return null;
    const next = change(items[index]);
    if (!next) return null;
    const list = [...items];
    list[index] = { ...next, updatedAt: new Date().toISOString() };
    return { items: list, result: list[index] };
  });

/**
 * Confere a fila e, se o prazo passou do limite, pausa a loja. Chamado a cada pedido novo ou mudança de etapa.
 * Devolve true quando pausou agora.
 */
export async function checkRush(businessId: string, now = Date.now()) {
  const [settings] = await readCollectionBy<StorefrontSettings>(SETTINGS, 'businessId', businessId);
  if (!settings?.rush?.enabled || !settings.rush.pauseAboveMinutes || rushPaused(settings, now)) return false;
  const estimate = await estimateFor(businessId, settings, now);
  if (!shouldPauseForRush(settings, estimate)) return false;
  const until = new Date(now + settings.rush.pauseMinutes * 60_000);
  // Reserva numa transação: dois pedidos ao mesmo tempo não criam duas pausas.
  const paused = await saveRushPause(businessId, (current) =>
    rushPaused(current, now)
      ? null
      : { ...current, rushPause: { until: until.toISOString(), startedAt: new Date(now).toISOString() } }
  );
  if (!paused) return false;
  publishLiveEvent(businessId, 'orders');
  try {
    const interruptionId = await pauseIfoodUntil(
      businessId,
      until,
      `Muitos pedidos agora: pausa automática de ${settings.rush.pauseMinutes} min`
    );
    if (interruptionId)
      await saveRushPause(businessId, (current) =>
        current.rushPause
          ? { ...current, rushPause: { ...current.rushPause, ifoodInterruptionId: interruptionId } }
          : null
      );
  } catch (error) {
    // O cardápio digital já está pausado; o iFood segue como está e o erro fica registrado.
    await reportServerError(error, 'ifood:pausa-automatica');
  }
  return true;
}

/** Pausa pedida pela loja ("Pausar por 30 min" no status da loja): usa a mesma pausa da cozinha cheia. */
export async function pausarLoja(businessId: string, minutos: number, now = Date.now()) {
  const until = new Date(now + minutos * 60_000).toISOString();
  const pausada = await saveRushPause(businessId, (current) => ({
    ...current,
    rushPause: { until, startedAt: new Date(now).toISOString() }
  }));
  if (pausada) publishLiveEvent(businessId, 'orders');
  return pausada ? until : null;
}

/** "Voltar a receber agora": encerra a pausa automática no cardápio e no iFood. */
export async function endRushPause(businessId: string) {
  let interruptionId: string | undefined;
  const updated = await saveRushPause(businessId, (current) => {
    if (!current.rushPause) return null;
    interruptionId = current.rushPause.ifoodInterruptionId;
    const { rushPause: _ended, ...rest } = current;
    return rest;
  });
  if (interruptionId)
    await resumeIfood(businessId, interruptionId).catch((error) => reportServerError(error, 'ifood:retomar-pausa'));
  if (updated) publishLiveEvent(businessId, 'orders');
  return Boolean(updated);
}

// Pedido aceito, pronto ou cancelado muda a fila: o freio confere de novo.
onOrderChange(({ order }) => checkRush(order.businessId).then(() => undefined));
