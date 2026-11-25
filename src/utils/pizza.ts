import type {
  MenuCategory,
  MenuProduct,
  OptionLibraryGroup,
  PizzaConfig,
  PizzaExtra,
  PizzaExtraList,
  PizzaSize,
  ProductOptionGroup
} from '../types';

/**
 * Categoria de pizza (como no Anota AI e no iFood): a categoria guarda os tamanhos, as bordas, as massas e
 * os adicionais, e cada sabor é um item com um preço por tamanho.
 *
 * Ao salvar, cada sabor ganha os complementos montados daqui (`compilePizzaMenu`):
 * - "Tamanho" (obrigatório), com o preço do sabor naquele tamanho;
 * - "Meio a meio com" / "Outros sabores", um grupo por tamanho, com os outros sabores da categoria. O sabor
 *   do item já conta na regra do tamanho (mais caro ou média), então o grupo soma só a diferença;
 * - Borda, Massa e Adicionais, com o preço do tamanho escolhido.
 * Assim o cardápio do cliente, o PDV, a conferência do pedido no servidor, a impressão e a cozinha continuam
 * lendo os complementos normais do produto, sem nenhum passo a mais.
 */

export const MAX_PIZZA_SIZES = 6;
const MAX_EXTRAS = 40;

const cents = (value: number) => Math.round(value * 100) / 100;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const amount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? cents(Math.min(parsed, 100_000)) : null;
};
const integer = (value: unknown, min: number, max: number, fallback: number) => {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
};
const same = (a: string, b: string) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/** Preços por tamanho: só os tamanhos que existem, com valor válido. */
function sanitizePrices(value: unknown, sizeIds: string[]) {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const prices: Record<string, number> = {};
  for (const id of sizeIds) {
    const price = raw[id] === undefined || raw[id] === '' ? null : amount(raw[id]);
    if (price !== null) prices[id] = price;
  }
  return prices;
}

function sanitizeList(value: unknown, sizeIds: string[], newId: () => string, single: boolean) {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, MAX_EXTRAS).flatMap((raw): PizzaExtra[] => {
    const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(item.name, 80);
    const prices = sanitizePrices(item.prices, sizeIds);
    if (!name || !Object.keys(prices).length) return [];
    return [{ id: text(item.id, 100) || newId(), name, prices, ...(item.soldOut === true ? { soldOut: true } : {}) }];
  });
  if (!items.length) return undefined;
  const max = single ? 1 : integer(input.max, 1, items.length, Math.min(3, items.length));
  const min = integer(input.min, 0, max, 0);
  return { min, max, items } satisfies PizzaExtraList;
}

/** Limpa a configuração de pizza vinda do painel. Sem nenhum tamanho válido, não é categoria de pizza. */
export function sanitizePizzaConfig(value: unknown, newId: () => string): PizzaConfig | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const seen = new Set<string>();
  const sizes = (Array.isArray(input.sizes) ? input.sizes : []).flatMap((raw): PizzaSize[] => {
    const size = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(size.name, 40);
    if (!name || seen.has(name.toLocaleLowerCase('pt-BR')) || seen.size >= MAX_PIZZA_SIZES) return [];
    seen.add(name.toLocaleLowerCase('pt-BR'));
    const slices = integer(size.slices, 0, 32, 0);
    return [
      {
        id: text(size.id, 100) || newId(),
        name,
        ...(slices ? { slices } : {}),
        maxFlavors: integer(size.maxFlavors, 1, 4, 1),
        pricing: size.pricing === 'average' ? 'average' : 'highest',
        ...(size.soldOut === true ? { soldOut: true } : {})
      }
    ];
  });
  if (!sizes.length) return undefined;
  const ids = sizes.map((size) => size.id);
  const crusts = sanitizeList(input.crusts, ids, newId, true);
  const doughs = sanitizeList(input.doughs, ids, newId, true);
  const extras = sanitizeList(input.extras, ids, newId, false);
  return { sizes, ...(crusts ? { crusts } : {}), ...(doughs ? { doughs } : {}), ...(extras ? { extras } : {}) };
}

/** Preços do sabor por tamanho (só tamanhos da categoria). */
export function sanitizeSizePrices(value: unknown, config: PizzaConfig | undefined) {
  if (!config || !value) return undefined;
  const prices = sanitizePrices(
    value,
    config.sizes.map((size) => size.id)
  );
  return Object.keys(prices).length ? prices : undefined;
}

/** "Grande (8 fatias)". */
export const sizeLabel = (size: Pick<PizzaSize, 'name' | 'slices'>) =>
  size.slices ? `${size.name} (${size.slices} fatias)` : size.name;

/**
 * Borda, massa ou adicionais: se o preço e a lista forem iguais em todos os tamanhos, um grupo só;
 * senão, um por tamanho (só aparece com aquele tamanho escolhido).
 */
function extraGroups(
  key: string,
  name: string,
  list: PizzaExtraList | undefined,
  sizes: PizzaSize[],
  sizeGroupId: string
): ProductOptionGroup[] {
  if (!list?.items.length || !sizes.length) return [];
  const optionsFor = (size: PizzaSize) =>
    list.items
      .filter((item) => item.prices[size.id] !== undefined)
      .map((item) => ({
        id: item.id,
        name: item.name,
        price: item.prices[size.id],
        ...(item.soldOut ? { available: false } : {})
      }));
  const base = (options: ProductOptionGroup['options']): Omit<ProductOptionGroup, 'id'> => {
    const max = Math.max(1, Math.min(list.max, options.length));
    return { name, min: Math.min(list.min, max), max, pricing: 'sum', options };
  };
  const perSize = sizes.map((size) => ({ size, options: optionsFor(size) }));
  const first = JSON.stringify(perSize[0].options);
  if (perSize.every((item) => JSON.stringify(item.options) === first))
    return perSize[0].options.length ? [{ id: `pz-${key}`, ...base(perSize[0].options) }] : [];
  return perSize
    .filter((item) => item.options.length)
    .map(({ size, options }) => ({
      id: `pz-${key}-${size.id}`,
      ...base(options),
      showIf: { groupId: sizeGroupId, optionIds: [`pz-${size.id}`] }
    }));
}

/** Complementos de um sabor, montados da categoria e dos outros sabores dela. */
export function pizzaFlavorGroups(
  flavor: Pick<MenuProduct, 'id' | 'sizePrices'>,
  config: PizzaConfig,
  flavors: Pick<MenuProduct, 'id' | 'name' | 'sizePrices' | 'available' | 'soldOut'>[]
): ProductOptionGroup[] {
  const prices = flavor.sizePrices ?? {};
  const sizes = config.sizes.filter((size) => prices[size.id] !== undefined);
  if (!sizes.length) return [];
  const sizeGroupId = 'pz-tamanho';
  const groups: ProductOptionGroup[] = [
    {
      id: sizeGroupId,
      name: 'Tamanho',
      min: 1,
      max: 1,
      pricing: 'sum',
      options: sizes.map((size) => ({
        id: `pz-${size.id}`,
        name: sizeLabel(size),
        price: prices[size.id],
        ...(size.soldOut ? { available: false } : {})
      }))
    }
  ];
  for (const size of sizes) {
    if (size.maxFlavors < 2) continue;
    const others = flavors
      .filter((other) => other.id !== flavor.id && other.sizePrices?.[size.id] !== undefined)
      .filter((other) => other.available !== false)
      .map((other) => ({
        id: other.id,
        name: other.name,
        price: other.sizePrices![size.id],
        ...(other.soldOut ? { available: false } : {})
      }));
    if (!others.length) continue;
    groups.push({
      id: `pz-sabores-${size.id}`,
      name: size.maxFlavors === 2 ? 'Meio a meio com' : 'Outros sabores',
      min: 0,
      max: Math.min(size.maxFlavors - 1, others.length),
      pricing: size.pricing,
      anchor: prices[size.id],
      options: others,
      showIf: { groupId: sizeGroupId, optionIds: [`pz-${size.id}`] }
    });
  }
  groups.push(
    ...extraGroups('borda', 'Borda', config.crusts, sizes, sizeGroupId),
    ...extraGroups('massa', 'Massa', config.doughs, sizes, sizeGroupId),
    ...extraGroups('adicionais', 'Adicionais', config.extras, sizes, sizeGroupId)
  );
  return groups;
}

/**
 * Monta os complementos de todos os sabores das categorias de pizza. Item numa categoria de pizza sem preço
 * por tamanho (ex.: refrigerante colocado ali) fica como está. Devolve produtos novos.
 */
export function compilePizzaMenu<
  T extends Pick<
    MenuProduct,
    'id' | 'name' | 'category' | 'price' | 'available' | 'soldOut' | 'sizePrices' | 'optionGroups'
  >
>(products: T[], categories: Pick<MenuCategory, 'name' | 'pizza'>[]): T[] {
  const pizzaCategories = categories.filter((category) => category.pizza?.sizes.length);
  return products.map((product) => {
    const category = pizzaCategories.find((item) => same(item.name, product.category));
    if (!category?.pizza) {
      if (!product.sizePrices) return product;
      // Saiu da categoria de pizza: perde os preços por tamanho (e os complementos montados por eles).
      const { sizePrices: _sizePrices, ...rest } = product;
      return { ...rest, optionGroups: product.optionGroups?.filter((group) => !group.id.startsWith('pz-')) } as T;
    }
    const sizePrices = sanitizeSizePrices(product.sizePrices, category.pizza);
    if (!sizePrices) return product;
    const flavors = products.filter((item) => same(item.category, product.category) && item.sizePrices);
    const optionGroups = pizzaFlavorGroups({ id: product.id, sizePrices }, category.pizza, flavors);
    return { ...product, price: 0, sizePrices, optionGroups };
  });
}

/** "Broto R$ 35 · Média R$ 42 · Grande R$ 49" (para a lista do gestor). */
export function sizePriceLine(sizePrices: Record<string, number> | undefined, config: PizzaConfig | undefined) {
  if (!config || !sizePrices) return [];
  return config.sizes
    .filter((size) => sizePrices[size.id] !== undefined)
    .map((size) => ({ id: size.id, name: size.name, price: sizePrices[size.id] }));
}

/** Fatias e sabores mais comuns pelo nome do tamanho, para a loja só ajustar. */
export function sizeDefaults(name: string): Pick<PizzaSize, 'slices' | 'maxFlavors'> {
  const key = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/broto|pequena|individual|mini/.test(key)) return { slices: 4, maxFlavors: 1 };
  if (/media|medio/.test(key)) return { slices: 6, maxFlavors: 2 };
  if (/gigante|familia|big/.test(key)) return { slices: 12, maxFlavors: 3 };
  return { slices: 8, maxFlavors: 2 };
}

/** Configuração inicial de uma categoria de pizza nova: Broto, Média e Grande. */
export function defaultPizzaConfig(newId: () => string): PizzaConfig {
  return {
    sizes: ['Broto', 'Média', 'Grande'].map((name) => ({
      id: newId(),
      name,
      ...sizeDefaults(name),
      pricing: 'highest'
    }))
  };
}

/** Listas da biblioteca com preço por tamanho (ex.: "Sabores de pizza"): dá para virar sabores. */
export const flavorLists = (library: OptionLibraryGroup[]) =>
  library.filter((group) => (group.sizes?.length ?? 0) > 0 && !/borda|massa|adicion/i.test(group.name));
export const crustLists = (library: OptionLibraryGroup[]) => library.filter((group) => /borda/i.test(group.name));

/** Coluna da biblioteca que não é tamanho de pizza (ex.: "Combo", o acréscimo do combo). */
export const notASize = (column: string) => /combo|promo|acr[eé]scimo/i.test(column);

/**
 * Categoria de pizza a partir das listas que a loja já tem na biblioteca: as colunas viram tamanhos,
 * as opções viram sabores (com o preço de cada coluna) e a lista de bordas vira as bordas.
 */
export function pizzaFromLibrary(
  flavorsList: OptionLibraryGroup,
  columns: string[],
  crustList: OptionLibraryGroup | undefined,
  newId: () => string,
  /** Tamanhos que a categoria já tem (pelo nome, ficam com o mesmo id). */
  current?: PizzaConfig
) {
  const sizes: PizzaSize[] = columns.map((column) => {
    const existing = current?.sizes.find((size) => same(size.name, column));
    return existing ?? { id: newId(), name: column, ...sizeDefaults(column), pricing: 'highest' };
  });
  const idOf = (column: string) => sizes[columns.indexOf(column)].id;
  const pricesFrom = (option: OptionLibraryGroup['options'][number], list: OptionLibraryGroup) =>
    Object.fromEntries(
      columns
        .filter((column) => (list.sizes?.length ? option.prices?.[column] !== undefined : true))
        .map((column) => [idOf(column), list.sizes?.length ? option.prices![column] : option.price])
    );
  const flavors = flavorsList.options.map((option) => ({
    name: option.name,
    sizePrices: pricesFrom(option, flavorsList),
    soldOut: option.available === false
  }));
  const crusts: PizzaExtraList | undefined = crustList?.options.length
    ? {
        min: 0,
        max: 1,
        items: crustList.options.map((option) => ({
          id: newId(),
          name: option.name,
          prices: pricesFrom(option, crustList),
          ...(option.available === false ? { soldOut: true } : {})
        }))
      }
    : current?.crusts;
  const config: PizzaConfig = {
    ...current,
    sizes,
    ...(crusts ? { crusts } : {})
  };
  return { config, flavors };
}
