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
 *
 * Recursos de cada grupo (todos opcionais, para os cardápios antigos continuarem iguais):
 * - `repeat`: a mesma opção pode ser escolhida várias vezes (2x Bacon, 10 peças de uramaki);
 *   o mínimo e o máximo contam as unidades, e `maxEach` limita cada opção;
 * - `freeCount` / `extraPrice`: as N escolhas mais baratas saem de graça e as outras custam
 *   pelo menos `extraPrice` (açaí: "4 complementos grátis, a partir do 5º R$ 2");
 * - `showIf`: o grupo só aparece se, em outro grupo, foi escolhida uma das opções indicadas;
 * - `section`: etapa mostrada ao cliente ("Pizza 1", "Pizza 2", "Bebida").
 */

export type OptionSelection = { groupId: string; optionIds: string[] };

/** Limites do cadastro: pizzarias e japoneses têm listas longas. */
export const MAX_OPTION_GROUPS = 20;
export const MAX_OPTIONS_PER_GROUP = 100;
/** Grupos com quantidade (peças de um combo japonês) podem passar do número de opções. */
const MAX_REPEAT_UNITS = 200;

const cents = (value: number) => Math.round(value * 100) / 100;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const amount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? cents(Math.min(parsed, 100_000)) : 0;
};
const integer = (value: unknown, min: number, max: number) => {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : min;
};

/** Limpa e valida os grupos vindos do gestor de cardápio. Grupos sem nome ou sem opção são descartados. */
export function sanitizeOptionGroups(value: unknown, newId: () => string): ProductOptionGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups = value.slice(0, MAX_OPTION_GROUPS).flatMap((raw): ProductOptionGroup[] => {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(input.name, 60);
    const options = (Array.isArray(input.options) ? input.options : [])
      .slice(0, MAX_OPTIONS_PER_GROUP)
      .flatMap((rawOption) => {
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
    const repeat = input.repeat === true;
    const max = integer(input.max, 1, repeat ? MAX_REPEAT_UNITS : options.length);
    const min = integer(input.min, 0, max);
    const pricing = input.pricing === 'highest' || input.pricing === 'average' ? input.pricing : 'sum';
    const group: ProductOptionGroup = { id: text(input.id, 100) || newId(), name, min, max, pricing, options };
    const section = text(input.section, 40);
    if (section) group.section = section;
    if (repeat) {
      group.repeat = true;
      const maxEach = integer(input.maxEach, 0, max);
      if (maxEach > 0 && maxEach < max) group.maxEach = maxEach;
    }
    if (pricing === 'sum') {
      const freeCount = integer(input.freeCount, 0, max);
      if (freeCount > 0) group.freeCount = freeCount;
      const extraPrice = amount(input.extraPrice);
      if (extraPrice > 0) group.extraPrice = extraPrice;
    }
    if (pricing !== 'sum' && input.anchor !== undefined && input.anchor !== null) group.anchor = amount(input.anchor);
    if (input.ask === true) group.ask = true;
    if (input.perUnit === true) group.perUnit = true;
    const libraryId = text(input.libraryId, 100);
    if (libraryId) {
      group.libraryId = libraryId;
      const librarySize = text(input.librarySize, 40);
      if (librarySize) group.librarySize = librarySize;
    }
    const showIf = input.showIf && typeof input.showIf === 'object' ? (input.showIf as Record<string, unknown>) : null;
    if (showIf) {
      const optionIds = (Array.isArray(showIf.optionIds) ? showIf.optionIds : [])
        .map((id) => text(id, 100))
        .filter(Boolean)
        .slice(0, 20);
      const groupId = text(showIf.groupId, 100);
      if (groupId && optionIds.length) group.showIf = { groupId, optionIds };
    }
    return [group];
  });
  // A condição só vale apontando para um grupo anterior e para opções que existem nele.
  groups.forEach((group, index) => {
    if (!group.showIf) return;
    const target = groups.slice(0, index).find((candidate) => candidate.id === group.showIf!.groupId);
    const optionIds = group.showIf.optionIds.filter((id) => target?.options.some((option) => option.id === id));
    if (!target || !optionIds.length) delete group.showIf;
    else group.showIf = { groupId: target.id, optionIds };
  });
  return groups.length ? groups : undefined;
}

/** Valor que um grupo soma ao produto, pelas opções escolhidas (uma entrada por unidade). */
export function groupPrice(
  group: Pick<ProductOptionGroup, 'pricing'> & Partial<Pick<ProductOptionGroup, 'freeCount' | 'extraPrice' | 'anchor'>>,
  prices: number[]
) {
  if (!prices.length) return 0;
  // Sabores a mais da pizza: o sabor do item entra na conta e o grupo soma só a diferença.
  if (group.anchor !== undefined && group.pricing !== 'sum') {
    const all = [group.anchor, ...prices];
    const total =
      group.pricing === 'highest' ? Math.max(...all) : all.reduce((sum, price) => sum + price, 0) / all.length;
    return cents(total - group.anchor);
  }
  if (group.pricing === 'highest') return Math.max(...prices);
  if (group.pricing === 'average') return cents(prices.reduce((sum, price) => sum + price, 0) / prices.length);
  if (group.freeCount || group.extraPrice) {
    // As mais baratas entram na faixa grátis; as outras custam no mínimo o preço extra.
    const sorted = [...prices].sort((a, b) => a - b);
    return cents(
      sorted.slice(group.freeCount ?? 0).reduce((sum, price) => sum + Math.max(price, group.extraPrice ?? 0), 0)
    );
  }
  return cents(prices.reduce((sum, price) => sum + price, 0));
}

/** Regra do grupo em palavras: "Escolha 1", "Até 3 (opcional)", "Escolha de 1 a 2". */
export function groupRule(group: Pick<ProductOptionGroup, 'min' | 'max'>) {
  if (group.min === group.max) return group.min === 1 ? 'Escolha 1' : `Escolha ${group.min}`;
  if (group.min === 0) return group.max === 1 ? 'Opcional' : `Até ${group.max} (opcional)`;
  return `Escolha de ${group.min} a ${group.max}`;
}

/** Detalhes extras da regra, para o cliente e para o atendente de IA: quantidade, faixa grátis. */
export function groupHints(
  group: Pick<ProductOptionGroup, 'repeat' | 'maxEach' | 'freeCount' | 'extraPrice' | 'pricing' | 'max'>
) {
  const hints: string[] = [];
  if (group.repeat) hints.push(group.maxEach ? `até ${group.maxEach} de cada` : 'pode repetir a mesma opção');
  if (group.pricing === 'sum' && group.freeCount)
    hints.push(
      `${group.freeCount === 1 ? 'a 1ª é grátis' : `${group.freeCount} grátis`}${
        group.extraPrice
          ? `, depois ${group.extraPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} cada`
          : ''
      }`
    );
  else if (group.pricing === 'sum' && group.extraPrice)
    hints.push(`cada uma ${group.extraPrice.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} ou mais`);
  return hints;
}

/** O grupo aparece? Sem condição, sempre; com condição, só se a opção indicada foi escolhida. */
export function groupVisible(group: Pick<ProductOptionGroup, 'showIf'>, selection: Partial<OptionSelection>[]) {
  if (!group.showIf) return true;
  const picked = selection.find((item) => item && item.groupId === group.showIf!.groupId)?.optionIds ?? [];
  return picked.some((id) => group.showIf!.optionIds.includes(id));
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
    // Grupo condicional escondido: o que estiver marcado nele não conta nem é cobrado.
    if (!groupVisible(group, chosen)) continue;
    const picked = chosen.find((item) => item && item.groupId === group.id);
    const raw = Array.isArray(picked?.optionIds)
      ? picked!.optionIds.filter((id): id is string => typeof id === 'string')
      : [];
    const ids = group.repeat ? raw : [...new Set(raw)];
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
    const counts = new Map<string, number>();
    valid.forEach((option) => counts.set(option.id, (counts.get(option.id) ?? 0) + 1));
    const maxEach = group.repeat ? (group.maxEach ?? group.max) : 1;
    const over = valid.find((option) => (counts.get(option.id) ?? 0) > maxEach);
    if (over) return { error: `${product.name}: no máximo ${maxEach} de "${over.name}" em "${group.name}".` };
    unitPrice += groupPrice(
      group,
      valid.map((option) => option.price)
    );
    for (const [optionId, quantity] of counts) {
      const option = valid.find((item) => item.id === optionId)!;
      options.push({
        groupId: group.id,
        group: group.name,
        optionId: option.id,
        name: option.name,
        price: option.price,
        ...(quantity > 1 ? { quantity } : {})
      });
    }
  }
  // Escolha de um grupo que não existe mais (cardápio mudou com o carrinho aberto).
  if (
    chosen.some(
      (item) =>
        item &&
        item.groupId &&
        item.optionIds?.length &&
        !(product.optionGroups ?? []).some((group) => group.id === item.groupId)
    )
  ) {
    return { error: `As opções de ${product.name} mudaram. Escolha de novo.` };
  }
  return { options, unitPrice: discounted(Math.max(0, unitPrice), product.discountPercent) };
}

/** Escolha inicial: em grupos obrigatórios de uma opção (e sem condição), já vem a primeira disponível. */
export function defaultSelection(product: Pick<MenuProduct, 'optionGroups'>): OptionSelection[] {
  return (product.optionGroups ?? []).map((group) => {
    const first = group.options.find((option) => option.available !== false);
    // "Perguntar sempre" (ex.: borda): nada vem marcado.
    const auto = group.min === 1 && group.max === 1 && !group.repeat && !group.showIf && !group.ask && first;
    return { groupId: group.id, optionIds: auto ? [first.id] : [] };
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

/** "2x Bacon" ou "Bacon". */
export const optionText = (option: Pick<OrderItemOption, 'name' | 'quantity'>) =>
  (option.quantity ?? 1) > 1 ? `${option.quantity}x ${option.name}` : option.name;

/** Complementos e observação do item em uma linha: "Tamanho: Grande · Adicionais: 2x Bacon, Cheddar · Obs.: sem cebola". */
export function itemDetails(item: Pick<StorefrontOrderItem, 'options' | 'note'>) {
  const groups = new Map<string, string[]>();
  for (const option of item.options ?? [])
    groups.set(option.group, [...(groups.get(option.group) ?? []), optionText(option)]);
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
    // Grupo condicional pode nem aparecer: não entra no "a partir de".
    if (group.min < 1 || group.showIf) continue;
    const prices = group.options
      .filter((option) => option.available !== false)
      .map((option) => option.price)
      .sort((a, b) => a - b);
    // Com quantidade, a opção mais barata pode ser repetida até completar o mínimo.
    const cheapest = group.repeat
      ? prices.length
        ? Array.from(
            { length: group.min },
            (_, index) => prices[Math.min(Math.floor(index / (group.maxEach ?? group.max)), prices.length - 1)]
          )
        : []
      : prices.slice(0, group.min);
    total += groupPrice(group, cheapest);
  }
  return discounted(total, product.discountPercent);
}

/** Produto com escolha obrigatória: pode ter preço base zero (o preço vem do tamanho, por exemplo). */
export const hasRequiredChoice = (product: Pick<MenuProduct, 'optionGroups'>) =>
  (product.optionGroups ?? []).some((group) => group.min >= 1 && !group.showIf);
