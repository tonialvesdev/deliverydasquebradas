import type { MenuProduct, OrderItemOption, ProductOptionGroup, StorefrontOrderItem } from '../types';

/**
 * Complementos dos produtos: grupos de escolha como "Tamanho" (escolha 1),
 * "Sabores" (meio a meio: até 2) ou "Adicionais" (até 3, opcional).
 *
 * O preço de um grupo depende da regra:
 * - "sum": soma as opções escolhidas (adicionais);
 * - "highest": cobra a opção mais cara (pizza meio a meio pelo sabor mais caro);
 * - "average": cobra a média das escolhidas (meio a meio pela média).
 * O valor do grupo é somado ao preço base do produto.
 */

export type OptionSelection = { groupId: string; optionIds: string[] };

const cents = (value: number) => Math.round(value * 100) / 100;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const amount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? cents(Math.min(parsed, 100_000)) : 0;
};

/** Limpa e valida os grupos vindos do gestor de cardápio. Grupos sem nome ou sem opção são descartados. */
export function sanitizeOptionGroups(value: unknown, newId: () => string): ProductOptionGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups = value.slice(0, 12).flatMap((raw): ProductOptionGroup[] => {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(input.name, 60);
    const options = (Array.isArray(input.options) ? input.options : []).slice(0, 40).flatMap((rawOption) => {
      const option = rawOption && typeof rawOption === 'object' ? (rawOption as Record<string, unknown>) : {};
      const optionName = text(option.name, 80);
      return optionName
        ? [
            {
              id: text(option.id, 100) || newId(),
              name: optionName,
              price: amount(option.price),
              ...(option.available === false ? { available: false } : {})
            }
          ]
        : [];
    });
    if (!name || !options.length) return [];
    const max = Math.max(1, Math.min(options.length, Math.floor(Number(input.max) || 1)));
    const min = Math.max(0, Math.min(max, Math.floor(Number(input.min) || 0)));
    const pricing = input.pricing === 'highest' || input.pricing === 'average' ? input.pricing : 'sum';
    return [{ id: text(input.id, 100) || newId(), name, min, max, pricing, options }];
  });
  return groups.length ? groups : undefined;
}

/** Valor que um grupo soma ao produto, pelas opções escolhidas. */
export function groupPrice(group: Pick<ProductOptionGroup, 'pricing'>, prices: number[]) {
  if (!prices.length) return 0;
  if (group.pricing === 'highest') return Math.max(...prices);
  if (group.pricing === 'average') return cents(prices.reduce((sum, price) => sum + price, 0) / prices.length);
  return cents(prices.reduce((sum, price) => sum + price, 0));
}

/** Regra do grupo em palavras: "Escolha 1", "Até 3 (opcional)", "Escolha de 1 a 2". */
export function groupRule(group: Pick<ProductOptionGroup, 'min' | 'max'>) {
  if (group.min === group.max) return group.min === 1 ? 'Escolha 1' : `Escolha ${group.min}`;
  if (group.min === 0) return group.max === 1 ? 'Opcional' : `Até ${group.max} (opcional)`;
  return `Escolha de ${group.min} a ${group.max}`;
}

/**
 * Confere as escolhas do cliente contra o cardápio e devolve as opções e o preço
 * unitário final. É a mesma conta no navegador (prévia) e no servidor (que manda).
 */
/** Preço com o desconto da promoção (percentual sobre o item inteiro). */
const discounted = (value: number, percent?: number) =>
  cents(percent ? value * (1 - Math.min(Math.max(percent, 0), 90) / 100) : value);

export function resolveSelection(
  product: Pick<MenuProduct, 'name' | 'price' | 'optionGroups' | 'discountPercent'>,
  selection: unknown
): { options: OrderItemOption[]; unitPrice: number } | { error: string } {
  const chosen = Array.isArray(selection) ? (selection as Partial<OptionSelection>[]) : [];
  const options: OrderItemOption[] = [];
  let unitPrice = product.price;
  for (const group of product.optionGroups ?? []) {
    const picked = chosen.find((item) => item && item.groupId === group.id);
    const ids = Array.isArray(picked?.optionIds)
      ? [...new Set(picked!.optionIds.filter((id): id is string => typeof id === 'string'))]
      : [];
    const found = ids.map((id) => group.options.find((option) => option.id === id));
    if (found.some((option) => !option || option.available === false))
      return { error: `Uma opção de "${group.name}" em ${product.name} não está mais disponível.` };
    if (found.length < group.min)
      return {
        error: `${product.name}: ${group.min === 1 ? 'escolha uma opção' : `escolha ${group.min} opções`} em "${group.name}".`
      };
    if (found.length > group.max)
      return { error: `${product.name}: escolha no máximo ${group.max} em "${group.name}".` };
    const valid = found as NonNullable<(typeof found)[number]>[];
    unitPrice += groupPrice(
      group,
      valid.map((option) => option.price)
    );
    valid.forEach((option) =>
      options.push({
        groupId: group.id,
        group: group.name,
        optionId: option.id,
        name: option.name,
        price: option.price
      })
    );
  }
  // Escolha de um grupo que não existe mais (cardápio mudou com o carrinho aberto).
  if (
    chosen.some(
      (item) => item && item.groupId && !(product.optionGroups ?? []).some((group) => group.id === item.groupId)
    )
  ) {
    return { error: `As opções de ${product.name} mudaram. Escolha de novo.` };
  }
  return { options, unitPrice: discounted(unitPrice, product.discountPercent) };
}

/** Escolha inicial: em grupos obrigatórios de uma opção, já vem a primeira disponível. */
export function defaultSelection(product: Pick<MenuProduct, 'optionGroups'>): OptionSelection[] {
  return (product.optionGroups ?? []).map((group) => {
    const first = group.options.find((option) => option.available !== false);
    return { groupId: group.id, optionIds: group.min === 1 && group.max === 1 && first ? [first.id] : [] };
  });
}

/** Linha do carrinho: mesmo produto com opções ou observação diferentes vira outra linha. */
export function lineKey(productId: string, selection: OptionSelection[] = [], note = '') {
  const parts = selection
    .filter((item) => item.optionIds.length)
    .map((item) => `${item.groupId}:${[...item.optionIds].sort().join(',')}`)
    .sort();
  return [productId, ...parts, note.trim() ? `obs:${note.trim().toLowerCase()}` : ''].filter(Boolean).join('|');
}

/** Complementos e observação do item em uma linha: "Tamanho: Grande · Adicionais: Bacon, Cheddar · Obs.: sem cebola". */
export function itemDetails(item: Pick<StorefrontOrderItem, 'options' | 'note'>) {
  const groups = new Map<string, string[]>();
  for (const option of item.options ?? []) groups.set(option.group, [...(groups.get(option.group) ?? []), option.name]);
  const parts = [...groups].map(
    ([group, names]) => `${group}: ${names.join(names.length === 2 && /sabor/i.test(group) ? ' / ' : ', ')}`
  );
  if (item.note) parts.push(`Obs.: ${item.note}`);
  return parts.join(' · ');
}

/** Nome do item com os detalhes, para listas de uma linha (PDV, comanda, mensagens). */
export const itemLabel = (item: Pick<StorefrontOrderItem, 'name' | 'options' | 'note'>) => {
  const details = itemDetails(item);
  return details ? `${item.name} (${details})` : item.name;
};

/** Menor preço possível do produto (o "a partir de" do cardápio): base + escolhas obrigatórias mais baratas. */
export function startingPrice(product: Pick<MenuProduct, 'price' | 'optionGroups' | 'discountPercent'>) {
  let total = product.price;
  for (const group of product.optionGroups ?? []) {
    if (group.min < 1) continue;
    const cheapest = group.options
      .filter((option) => option.available !== false)
      .map((option) => option.price)
      .sort((a, b) => a - b)
      .slice(0, group.min);
    total += groupPrice(group, cheapest);
  }
  return discounted(total, product.discountPercent);
}

/** Produto com escolha obrigatória: pode ter preço base zero (o preço vem do tamanho, por exemplo). */
export const hasRequiredChoice = (product: Pick<MenuProduct, 'optionGroups'>) =>
  (product.optionGroups ?? []).some((group) => group.min >= 1);
