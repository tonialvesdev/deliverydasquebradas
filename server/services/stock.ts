import { randomUUID } from 'node:crypto';
import type { StorefrontOrder, StorefrontOrderStatus } from '../../src/types';
import {
  mergeLines,
  orderConsumption,
  round3,
  round4,
  type Ingredient,
  type Recipe,
  type RecipeLine,
  type StockMovement,
  type StockMovementType
} from '../../src/utils/estoque';
import { mutateCollection, readCollectionBy } from '../database/repository';

/**
 * Estoque dos insumos. A baixa dos pedidos é idempotente: o "livro" de cada pedido (`stock-ledger`)
 * guarda o que já foi baixado dele, e cada sincronização só aplica a diferença entre o que o pedido
 * deve consumir agora e o que já consumiu. Reenviar o mesmo status, reabrir ou editar o pedido
 * nunca baixa duas vezes; cancelar devolve exatamente o que foi baixado.
 */

export const INGREDIENTS = 'stock-ingredients';
export const RECIPES = 'stock-recipes';
export const MOVEMENTS = 'stock-movements';
const LEDGER = 'stock-ledger';

/** Quantos lançamentos de movimentação cada loja mantém (os mais antigos saem primeiro). */
export const MAX_MOVEMENTS_PER_BUSINESS = 3000;
/** O livro de um pedido é descartado depois disso: pedido tão antigo não é mais cancelado nem editado. */
const LEDGER_DAYS = 120;

type Ledger = { id: string; businessId: string; lines: RecipeLine[]; updatedAt: string };

/**
 * Etapas em que o pedido já consome insumos: a baixa acontece quando o pedido é aceito e entra em preparo
 * (antes disso ele ainda pode ser recusado; depois de aceito a cozinha já está usando os ingredientes).
 * Pedidos que pulam direto para entrega/concluído (balcão) também são baixados.
 */
const CONSUMING: StorefrontOrderStatus[] = ['preparing', 'ready', 'delivery', 'finished'];
export const consumesStock = (status: StorefrontOrderStatus) => CONSUMING.includes(status);

/** Acrescenta lançamentos e mantém só os mais recentes de cada loja. */
export async function appendMovements(businessId: string, movements: StockMovement[]) {
  if (!movements.length) return;
  await mutateCollection<StockMovement, true>(MOVEMENTS, (items) => {
    let next = [...items, ...movements];
    const own = next.filter((item) => item.businessId === businessId).length;
    if (own > MAX_MOVEMENTS_PER_BUSINESS) {
      let excess = own - MAX_MOVEMENTS_PER_BUSINESS;
      next = next.filter((item) => item.businessId !== businessId || excess-- <= 0);
    }
    return { items: next, result: true };
  });
}

/** Soma `delta` (positivo sai do estoque, negativo volta) nos insumos e devolve os lançamentos feitos. */
async function applyConsumption(order: StorefrontOrder, delta: RecipeLine[], reason: string) {
  const at = new Date().toISOString();
  const movements = await mutateCollection<Ingredient, StockMovement[]>(INGREDIENTS, (items) => {
    const made: StockMovement[] = [];
    const next = items.map((ingredient) => {
      const line =
        ingredient.businessId === order.businessId
          ? delta.find((item) => item.ingredientId === ingredient.id)
          : undefined;
      if (!line) return ingredient;
      made.push({
        id: randomUUID(),
        businessId: order.businessId,
        ingredientId: ingredient.id,
        ingredientName: ingredient.name,
        type: line.quantity > 0 ? 'sale' : 'return',
        quantity: round3(-line.quantity),
        reason,
        orderId: order.id,
        orderNumber: order.orderNumber,
        at
      });
      return { ...ingredient, stock: round3(ingredient.stock - line.quantity), updatedAt: at };
    });
    return made.length ? { items: next, result: made } : null;
  });
  await appendMovements(order.businessId, movements ?? []);
}

/**
 * Faz o estoque refletir o pedido: consome os insumos das fichas técnicas se o pedido está aceito,
 * devolve se foi cancelado, ajusta a diferença se foi editado. Seguro para chamar quantas vezes quiser.
 */
export async function syncOrderStock(order: StorefrontOrder) {
  const recipes = await readCollectionBy<Recipe>(RECIPES, 'businessId', order.businessId);
  const wanted = consumesStock(order.status) ? orderConsumption(order, recipes) : [];
  // A diferença é calculada e registrada no livro numa única transação: duas chamadas ao mesmo tempo
  // não enxergam o mesmo "antes", então só uma delas baixa.
  const claim = await mutateCollection<Ledger, { delta: RecipeLine[]; previous: RecipeLine[] }>(LEDGER, (entries) => {
    const index = entries.findIndex((entry) => entry.id === order.id);
    const previous = index >= 0 ? entries[index].lines : [];
    const delta = mergeLines([
      ...wanted,
      ...previous.map((line) => ({ ingredientId: line.ingredientId, quantity: -line.quantity }))
    ]);
    if (!delta.length) return null;
    const now = new Date();
    const limit = now.getTime() - LEDGER_DAYS * 86_400_000;
    const kept = entries.filter((entry, position) => position === index || Date.parse(entry.updatedAt) >= limit);
    const entry: Ledger = { id: order.id, businessId: order.businessId, lines: wanted, updatedAt: now.toISOString() };
    const at = kept.findIndex((item) => item.id === order.id);
    const next = [...kept];
    if (wanted.length) {
      if (at >= 0) next[at] = entry;
      else next.push(entry);
    } else if (at >= 0) next.splice(at, 1);
    return { items: next, result: { delta, previous } };
  });
  if (!claim) return;
  try {
    await applyConsumption(
      order,
      claim.delta,
      order.status === 'cancelled'
        ? 'Pedido cancelado'
        : !consumesStock(order.status)
          ? 'Pedido reaberto'
          : claim.previous.length
            ? 'Pedido alterado'
            : // Primeira baixa do pedido: é a venda em si, e não uma alteração.
              'Pedido aceito'
    );
  } catch (error) {
    // Não deixa o livro afirmar que baixou o que não baixou: a próxima sincronização tenta de novo.
    await mutateCollection<Ledger, true>(LEDGER, (entries) => {
      const rest = entries.filter((entry) => entry.id !== order.id);
      const restored: Ledger[] = claim.previous.length
        ? [
            ...rest,
            { id: order.id, businessId: order.businessId, lines: claim.previous, updatedAt: new Date().toISOString() }
          ]
        : rest;
      return { items: restored, result: true };
    }).catch(() => undefined);
    throw error;
  }
}

export type ManualMovement = {
  type: Extract<StockMovementType, 'purchase' | 'adjustment' | 'loss'>;
  quantity: number;
  unitCost?: number;
  reason?: string;
  by?: string;
};

/**
 * Compra, ajuste ou perda de um insumo. A compra com custo recalcula o custo médio ponderado;
 * a perda sempre tira do estoque; o ajuste aceita variação positiva ou negativa (contagem).
 */
export async function recordManualMovement(businessId: string, ingredientId: string, input: ManualMovement) {
  const at = new Date().toISOString();
  const outcome = await mutateCollection<Ingredient, { ingredient: Ingredient; movement: StockMovement }>(
    INGREDIENTS,
    (items) => {
      const index = items.findIndex((item) => item.id === ingredientId && item.businessId === businessId);
      if (index < 0) return null;
      const ingredient = items[index];
      const change =
        input.type === 'loss'
          ? -Math.abs(input.quantity)
          : input.type === 'purchase'
            ? Math.abs(input.quantity)
            : input.quantity;
      let cost = ingredient.cost;
      if (input.type === 'purchase' && input.unitCost !== undefined && input.unitCost >= 0) {
        const held = Math.max(0, ingredient.stock);
        cost =
          held + change > 0
            ? round4((held * ingredient.cost + change * input.unitCost) / (held + change))
            : input.unitCost;
      }
      const updated: Ingredient = { ...ingredient, stock: round3(ingredient.stock + change), cost, updatedAt: at };
      const movement: StockMovement = {
        id: randomUUID(),
        businessId,
        ingredientId,
        ingredientName: ingredient.name,
        type: input.type,
        quantity: round3(change),
        ...(input.type === 'purchase' && input.unitCost !== undefined ? { unitCost: input.unitCost } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
        ...(input.by ? { by: input.by } : {}),
        at
      };
      const next = [...items];
      next[index] = updated;
      return { items: next, result: { ingredient: updated, movement } };
    }
  );
  if (!outcome) return null;
  await appendMovements(businessId, [outcome.movement]);
  return outcome;
}
