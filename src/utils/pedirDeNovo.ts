import type { MenuProduct, OrderItemOption, StorefrontOrder, StorefrontOrderItem } from '../types';
import { lineKey, resolveSelection, type OptionSelection } from './productOptions';

/**
 * "Pedir de novo": refaz o carrinho do cardápio com os itens de um pedido anterior.
 * O cardápio pode ter mudado desde então: o que não existe mais, está indisponível ou teve os
 * complementos alterados fica de fora (e é avisado); o resto entra com o preço de hoje.
 */

/** Linha do carrinho do cardápio público (mesmo formato de CartLine em pages/Storefront.tsx). */
export type RepeatLine = { key: string; productId: string; quantity: number; options: OptionSelection[]; note: string };
export type RepeatItem = Pick<
  StorefrontOrderItem,
  'productId' | 'name' | 'quantity' | 'unitPrice' | 'options' | 'note'
>;
export type RepeatResult = {
  lines: RepeatLine[];
  /** Itens que não puderam voltar ao carrinho, com o motivo em palavras. */
  unavailable: { name: string; reason: string }[];
  /** Itens que voltaram, mas com preço diferente do pedido anterior. */
  repriced: string[];
};

/** As opções gravadas no pedido viram a escolha de complementos do carrinho (uma entrada por grupo). */
export function selectionFromOptions(
  options: Pick<OrderItemOption, 'groupId' | 'optionId' | 'quantity'>[] = []
): OptionSelection[] {
  const groups = new Map<string, string[]>();
  // "3x Bacon" volta como três escolhas de Bacon.
  for (const option of options)
    groups.set(option.groupId, [
      ...(groups.get(option.groupId) ?? []),
      ...Array.from({ length: Math.max(1, Math.min(option.quantity ?? 1, 200)) }, () => option.optionId)
    ]);
  return [...groups].map(([groupId, optionIds]) => ({ groupId, optionIds }));
}

/** Monta as linhas do carrinho a partir dos itens do pedido anterior e do cardápio de agora. */
export function rebuildCart(items: RepeatItem[], products: MenuProduct[]): RepeatResult {
  const lines: RepeatLine[] = [];
  const unavailable: RepeatResult['unavailable'] = [];
  const repriced: string[] = [];
  for (const item of items) {
    const product = products.find((candidate) => candidate.id === item.productId);
    if (!product || product.available === false || product.soldOut) {
      unavailable.push({ name: item.name, reason: 'não está mais disponível' });
      continue;
    }
    const options = selectionFromOptions(item.options);
    const chosen = resolveSelection(product, options);
    if ('error' in chosen) {
      unavailable.push({ name: item.name, reason: 'os complementos mudaram ou acabaram' });
      continue;
    }
    const quantity = Math.min(50, Math.max(1, Math.floor(Number(item.quantity)) || 1));
    const note = typeof item.note === 'string' ? item.note.trim().slice(0, 140) : '';
    const key = lineKey(product.id, options, note);
    const same = lines.find((line) => line.key === key);
    if (same) same.quantity = Math.min(50, same.quantity + quantity);
    else lines.push({ key, productId: product.id, quantity, options, note });
    if (Math.abs(chosen.unitPrice - item.unitPrice) >= 0.01) repriced.push(product.name);
  }
  return { lines, unavailable, repriced };
}

/** Soma o que já está no carrinho com as linhas do pedido repetido (mesma linha = soma as quantidades). */
export function mergeCartLines(current: RepeatLine[], added: RepeatLine[]): RepeatLine[] {
  const merged = current.map((line) => ({ ...line }));
  for (const line of added) {
    const same = merged.find((candidate) => candidate.key === line.key);
    if (same) same.quantity = Math.min(50, same.quantity + line.quantity);
    else merged.push({ ...line });
  }
  return merged;
}

/** Frase com o que ficou de fora: "Pizza X não está mais disponível; Suco Y: os complementos mudaram ou acabaram." */
export function unavailableText(unavailable: RepeatResult['unavailable']) {
  return unavailable.map((item) => `${item.name} (${item.reason})`).join('; ');
}

/* ---------- último pedido deste navegador ---------- */

/** Resumo do último pedido feito neste navegador, para o cartão "Seu último pedido" do cardápio. */
export type LastOrder = { token: string; orderNumber: number; total: number; createdAt: string; items: RepeatItem[] };

export const lastOrderKey = (slug: string) => `maispedido:last-order:${slug}`;

/** O que guardar do pedido: só o necessário para refazer o carrinho (nada de endereço ou telefone). */
export function lastOrderOf(
  order: Pick<StorefrontOrder, 'publicToken' | 'orderNumber' | 'total' | 'createdAt' | 'items'>
): LastOrder {
  return {
    token: order.publicToken,
    orderNumber: order.orderNumber,
    total: order.total,
    createdAt: order.createdAt,
    items: order.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      ...(item.options?.length ? { options: item.options } : {}),
      ...(item.note ? { note: item.note } : {})
    }))
  };
}

/** Lê o que está guardado no navegador, sem confiar nele: dado estragado vira "nenhum pedido". */
export function readLastOrder(value: unknown): LastOrder | null {
  const entry = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (!entry || typeof entry.token !== 'string' || !entry.token || !Array.isArray(entry.items)) return null;
  const items = entry.items.flatMap((raw): RepeatItem[] => {
    const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    if (typeof item.productId !== 'string' || typeof item.name !== 'string' || !(Number(item.quantity) > 0)) return [];
    const options = Array.isArray(item.options)
      ? item.options.filter(
          (option): option is OrderItemOption =>
            Boolean(option) && typeof option.groupId === 'string' && typeof option.optionId === 'string'
        )
      : undefined;
    return [
      {
        productId: item.productId,
        name: item.name,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice) || 0,
        ...(options?.length ? { options } : {}),
        ...(typeof item.note === 'string' && item.note ? { note: item.note } : {})
      }
    ];
  });
  if (!items.length) return null;
  return {
    token: entry.token,
    orderNumber: Number(entry.orderNumber) || 0,
    total: Number(entry.total) || 0,
    createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
    items
  };
}
