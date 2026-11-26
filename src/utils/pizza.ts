import type { MenuProduct, PizzaChoiceList, ProductOptionGroup, ProductPizza } from '../types';

/**
 * Pizza (como no Anota AI, só que mais simples): cada pizza da categoria tem os próprios tamanhos com preço
 * (pelo menos um), e bordas, complementos e adicionais digitados à mão, cada lista com mínimo e máximo.
 *
 * Ao salvar, cada pizza ganha os complementos montados daqui (`compilePizzaMenu`):
 * - "Tamanho" (obrigatório), com o preço da pizza naquele tamanho;
 * - "Meio a meio com" / "Outros sabores", um grupo por tamanho que aceita mais de um sabor, com as outras
 *   pizzas da categoria que têm um tamanho de mesmo nome. A pizza sai pelo sabor mais caro: o sabor do item
 *   já conta, então o grupo soma só a diferença;
 * - Borda: se a pizza tem borda, o cliente responde ("Sem borda" ou uma delas), uma vez por pizza. Vem
 *   obrigatória; se a loja desligar, fica opcional (sem a opção "Sem borda");
 * - Complementos e Adicionais, com o mínimo e o máximo escolhidos.
 * Assim o cardápio do cliente, o PDV, a conferência do pedido no servidor, a impressão e a cozinha continuam
 * lendo os complementos normais do produto, sem nenhum passo a mais.
 */

export const MAX_PIZZA_SIZES = 6;
const MAX_ITEMS = 40;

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
const key = (value: string) => value.trim().toLocaleLowerCase('pt-BR');
const same = (a: string, b: string) => key(a) === key(b);

export const PIZZA_LISTS = [
  { key: 'crusts', id: 'pz-borda', name: 'Borda', item: 'borda', plural: 'Bordas', example: 'Ex.: Catupiry' },
  {
    key: 'complements',
    id: 'pz-complementos',
    name: 'Complementos',
    item: 'complemento',
    plural: 'Complementos',
    example: 'Ex.: Massa integral'
  },
  {
    key: 'extras',
    id: 'pz-adicionais',
    name: 'Adicionais',
    item: 'adicional',
    plural: 'Adicionais',
    example: 'Ex.: Bacon'
  }
] as const;
export type PizzaListKey = (typeof PIZZA_LISTS)[number]['key'];

function sanitizeList(value: unknown, newId: () => string): PizzaChoiceList | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, MAX_ITEMS).flatMap((raw) => {
    const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(item.name, 80);
    const price = amount(item.price);
    if (!name || price === null) return [];
    return [{ id: text(item.id, 100) || newId(), name, price, ...(item.soldOut === true ? { soldOut: true } : {}) }];
  });
  if (!items.length) return undefined;
  const max = integer(input.max, 1, items.length, 1);
  return { min: integer(input.min, 0, max, 0), max, items };
}

/** Borda: uma por pizza, sempre perguntada (mínimo e máximo não se aplicam). */
function sanitizeCrusts(value: unknown, newId: () => string): PizzaChoiceList | undefined {
  const list = sanitizeList(value, newId);
  // Obrigatória por padrão; só fica opcional quando a loja desliga (mínimo 0).
  const optional = Boolean(value && typeof value === 'object' && (value as Record<string, unknown>).min === 0);
  return list ? { min: optional ? 0 : 1, max: 1, items: list.items } : undefined;
}

/** Limpa a pizza vinda do painel. Sem nenhum tamanho com nome e preço, não é pizza. */
export function sanitizeProductPizza(value: unknown, newId: () => string): ProductPizza | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const seen = new Set<string>();
  const sizes = (Array.isArray(input.sizes) ? input.sizes : []).flatMap((raw) => {
    const size = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(size.name, 40);
    const price = amount(size.price);
    if (!name || !price || seen.has(key(name)) || seen.size >= MAX_PIZZA_SIZES) return [];
    seen.add(key(name));
    return [
      {
        id: text(size.id, 100) || newId(),
        name,
        price,
        maxFlavors: integer(size.maxFlavors, 1, 4, 1),
        ...(size.soldOut === true ? { soldOut: true } : {})
      }
    ];
  });
  if (!sizes.length) return undefined;
  const pizza: ProductPizza = { sizes };
  for (const list of PIZZA_LISTS) {
    const clean = list.key === 'crusts' ? sanitizeCrusts(input[list.key], newId) : sanitizeList(input[list.key], newId);
    if (clean) pizza[list.key] = clean;
  }
  return pizza;
}

type PizzaProduct = Pick<MenuProduct, 'id' | 'name' | 'category' | 'available' | 'soldOut' | 'pizza'>;

/** Complementos de uma pizza, montados dela e das outras pizzas da mesma categoria (meio a meio). */
export function pizzaGroups(product: PizzaProduct, others: PizzaProduct[]): ProductOptionGroup[] {
  const pizza = product.pizza;
  if (!pizza?.sizes.length) return [];
  const sizeGroupId = 'pz-tamanho';
  const groups: ProductOptionGroup[] = [
    {
      id: sizeGroupId,
      name: 'Tamanho',
      min: 1,
      max: 1,
      pricing: 'sum',
      options: pizza.sizes.map((size) => ({
        id: `pz-${size.id}`,
        name: size.name,
        price: size.price,
        ...(size.soldOut ? { available: false } : {})
      }))
    }
  ];
  for (const size of pizza.sizes) {
    if (size.maxFlavors < 2) continue;
    const options = others.flatMap((other) => {
      if (other.id === product.id || other.available === false || !same(other.category, product.category)) return [];
      const match = other.pizza?.sizes.find((item) => same(item.name, size.name));
      if (!match) return [];
      return [
        {
          id: other.id,
          name: other.name,
          price: match.price,
          ...(other.soldOut || match.soldOut ? { available: false } : {})
        }
      ];
    });
    if (!options.length) continue;
    groups.push({
      id: `pz-sabores-${size.id}`,
      name: size.maxFlavors === 2 ? 'Meio a meio com' : 'Outros sabores',
      min: 0,
      max: Math.min(size.maxFlavors - 1, options.length),
      pricing: 'highest',
      anchor: size.price,
      options,
      showIf: { groupId: sizeGroupId, optionIds: [`pz-${size.id}`] }
    });
  }
  // Borda: pergunta sempre, uma por pizza ("Sem borda" ou uma das bordas), e para cada pizza da quantidade.
  // Opcional (a loja desligou o obrigatório): o cliente pode pular, e não escolher já é "sem borda".
  const crustRequired = (pizza.crusts?.min ?? 1) > 0;
  if (pizza.crusts?.items.length)
    groups.push({
      id: 'pz-borda',
      name: 'Borda',
      min: crustRequired ? 1 : 0,
      max: 1,
      pricing: 'sum',
      ...(crustRequired ? { ask: true } : {}),
      perUnit: true,
      options: [
        ...(crustRequired ? [{ id: 'pz-sem-borda', name: 'Sem borda', price: 0 }] : []),
        ...pizza.crusts.items.map((item) => ({
          id: item.id,
          name: item.name,
          price: item.price,
          ...(item.soldOut ? { available: false } : {})
        }))
      ]
    });
  for (const list of PIZZA_LISTS) {
    if (list.key === 'crusts') continue;
    const choices = pizza[list.key];
    if (!choices?.items.length) continue;
    const max = Math.max(1, Math.min(choices.max, choices.items.length));
    groups.push({
      id: list.id,
      name: list.name,
      min: Math.min(choices.min, max),
      max,
      pricing: 'sum',
      options: choices.items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        ...(item.soldOut ? { available: false } : {})
      }))
    });
  }
  return groups;
}

/** Monta os complementos de todas as pizzas do cardápio. Os outros produtos ficam como estão. */
export function compilePizzaMenu<T extends PizzaProduct & Pick<MenuProduct, 'price' | 'optionGroups'>>(
  products: T[]
): T[] {
  const pizzas = products.filter((product) => product.pizza?.sizes.length);
  if (!pizzas.length) return products;
  return products.map((product) =>
    product.pizza?.sizes.length ? { ...product, price: 0, optionGroups: pizzaGroups(product, pizzas) } : product
  );
}

/**
 * Pizza cadastrada do jeito antigo (item comum com o grupo "Tamanho"): monta a pizza nova com os mesmos
 * tamanhos (preço base + preço do tamanho), as bordas e os adicionais que ela já tinha. Sem grupo de
 * tamanho, devolve nada (a pessoa digita os tamanhos).
 */
export function pizzaFromGroups(
  product: Pick<MenuProduct, 'price' | 'optionGroups'>,
  newId: () => string
): ProductPizza | undefined {
  const groups = product.optionGroups ?? [];
  const sizeGroup = groups.find((group) => /tamanho/i.test(group.name) && group.min >= 1 && group.max === 1);
  if (!sizeGroup) return undefined;
  const flavorGroup = groups.find((group) => /sabor/i.test(group.name) && group.max > 1);
  const sizes = sizeGroup.options.slice(0, MAX_PIZZA_SIZES).map((option) => ({
    id: newId(),
    name: option.name,
    price: cents(product.price + option.price),
    maxFlavors: Math.min(4, flavorGroup?.max ?? 1),
    ...(option.available === false ? { soldOut: true } : {})
  }));
  const listFrom = (pattern: RegExp, crust: boolean): PizzaChoiceList | undefined => {
    const group = groups.find((item) => item !== sizeGroup && pattern.test(item.name));
    const items = (group?.options ?? [])
      .filter((option) => !(crust && /^sem\b/i.test(option.name.trim())))
      .map((option) => ({
        id: newId(),
        name: option.name,
        price: option.price,
        ...(option.available === false ? { soldOut: true } : {})
      }));
    if (!group || !items.length) return undefined;
    return crust
      ? { min: 1, max: 1, items }
      : { min: Math.min(group.min, items.length), max: Math.max(1, Math.min(group.max, items.length)), items };
  };
  const pizza: ProductPizza = { sizes };
  const crusts = listFrom(/borda/i, true);
  const extras = listFrom(/adiciona/i, false);
  if (crusts) pizza.crusts = crusts;
  if (extras) pizza.extras = extras;
  return pizza;
}
