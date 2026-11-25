import { describe, expect, it } from 'vitest';
import type { MenuProduct, OptionLibraryGroup, PizzaConfig } from '../types';
import { sanitizeCategories } from './cardapio';
import { compilePizzaMenu, pizzaFromLibrary, sanitizePizzaConfig } from './pizza';
import { resolveSelection, sanitizeOptionGroups, startingPrice } from './productOptions';
import { buildExamples } from './modelosCardapio';

let seq = 0;
const newId = () => `id-${++seq}`;

const config: PizzaConfig = {
  sizes: [
    { id: 'broto', name: 'Broto', slices: 4, maxFlavors: 1, pricing: 'highest' },
    { id: 'grande', name: 'Grande', slices: 8, maxFlavors: 2, pricing: 'highest' },
    { id: 'gigante', name: 'Gigante', slices: 12, maxFlavors: 3, pricing: 'average' }
  ],
  crusts: {
    min: 0,
    max: 1,
    items: [
      { id: 'catupiry', name: 'Catupiry', prices: { broto: 6, grande: 10, gigante: 12 } },
      { id: 'cheddar', name: 'Cheddar', prices: { grande: 10, gigante: 12 } }
    ]
  },
  doughs: {
    min: 1,
    max: 1,
    items: [
      { id: 'tradicional', name: 'Tradicional', prices: { broto: 0, grande: 0, gigante: 0 } },
      { id: 'integral', name: 'Integral', prices: { broto: 3, grande: 3, gigante: 3 } }
    ]
  }
};

const flavor = (id: string, sizePrices: Record<string, number>, extra: Partial<MenuProduct> = {}) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  description: '',
  category: 'Pizzas',
  price: 0,
  available: true,
  sizePrices,
  ...extra
});

type Item = Omit<MenuProduct, 'businessId'>;
const menu = () =>
  compilePizzaMenu<Item>(
    [
      flavor('calabresa', { broto: 30, grande: 50, gigante: 70 }),
      flavor('portuguesa', { broto: 34, grande: 56, gigante: 76 }),
      flavor('camarao', { grande: 74, gigante: 90 }),
      flavor('mussarela', { grande: 48, gigante: 68 }, { soldOut: true }),
      { id: 'coca', name: 'Coca', description: '', category: 'Bebidas', price: 12, available: true }
    ],
    [{ name: 'Pizzas', pizza: config }]
  );
const find = (id: string) => menu().find((item) => item.id === id)!;

describe('categoria de pizza', () => {
  it('monta tamanho, meio a meio por tamanho, borda e massa no sabor', () => {
    const calabresa = find('calabresa');
    expect(calabresa.price).toBe(0);
    expect(calabresa.optionGroups!.map((group) => group.id)).toEqual([
      'pz-tamanho',
      'pz-sabores-grande',
      'pz-sabores-gigante',
      'pz-borda-broto',
      'pz-borda-grande',
      'pz-borda-gigante',
      'pz-massa'
    ]);
    const tamanho = calabresa.optionGroups![0];
    expect(tamanho.options.map((option) => `${option.name} ${option.price}`)).toEqual([
      'Broto (4 fatias) 30',
      'Grande (8 fatias) 50',
      'Gigante (12 fatias) 70'
    ]);
    // Meio a meio só com os outros sabores que existem no tamanho; esgotado aparece apagado.
    const meio = calabresa.optionGroups![1];
    expect(meio.name).toBe('Meio a meio com');
    expect(meio.max).toBe(1);
    expect(meio.options.map((option) => [option.id, option.available !== false])).toEqual([
      ['portuguesa', true],
      ['camarao', true],
      ['mussarela', false]
    ]);
    expect(calabresa.optionGroups![2]).toMatchObject({ name: 'Outros sabores', max: 2, pricing: 'average' });
    expect(startingPrice(calabresa)).toBe(30);
  });

  it('cobra pelo sabor mais caro: meio calabresa, meio camarão grande sai pelo camarão', () => {
    const calabresa = find('calabresa');
    const result = resolveSelection(calabresa, [
      { groupId: 'pz-tamanho', optionIds: ['pz-grande'] },
      { groupId: 'pz-sabores-grande', optionIds: ['camarao'] },
      { groupId: 'pz-borda-grande', optionIds: ['cheddar'] },
      { groupId: 'pz-massa', optionIds: ['integral'] }
    ]);
    expect(result).toMatchObject({ unitPrice: 74 + 10 + 3 });
    // Sabor do item mais caro que o outro: não soma nada.
    const camarao = find('camarao');
    expect(
      resolveSelection(camarao, [
        { groupId: 'pz-tamanho', optionIds: ['pz-grande'] },
        { groupId: 'pz-sabores-grande', optionIds: ['calabresa'] },
        { groupId: 'pz-massa', optionIds: ['tradicional'] }
      ])
    ).toMatchObject({ unitPrice: 74 });
  });

  it('cobra pela média no tamanho com essa regra (pode baratear a pizza)', () => {
    const portuguesa = find('portuguesa');
    const result = resolveSelection(portuguesa, [
      { groupId: 'pz-tamanho', optionIds: ['pz-gigante'] },
      { groupId: 'pz-sabores-gigante', optionIds: ['calabresa'] },
      { groupId: 'pz-massa', optionIds: ['tradicional'] }
    ]);
    expect(result).toMatchObject({ unitPrice: 73 });
  });

  it('confere o que o cliente manda: massa obrigatória, borda que não existe no tamanho, sabor esgotado', () => {
    const calabresa = find('calabresa');
    expect(resolveSelection(calabresa, [{ groupId: 'pz-tamanho', optionIds: ['pz-grande'] }])).toHaveProperty('error');
    // Cheddar não existe no broto: a borda do broto não tem essa opção.
    expect(
      resolveSelection(calabresa, [
        { groupId: 'pz-tamanho', optionIds: ['pz-broto'] },
        { groupId: 'pz-borda-broto', optionIds: ['cheddar'] },
        { groupId: 'pz-massa', optionIds: ['tradicional'] }
      ])
    ).toHaveProperty('error');
    expect(
      resolveSelection(calabresa, [
        { groupId: 'pz-tamanho', optionIds: ['pz-grande'] },
        { groupId: 'pz-sabores-grande', optionIds: ['mussarela'] },
        { groupId: 'pz-massa', optionIds: ['tradicional'] }
      ])
    ).toHaveProperty('error');
    // A escolha num tamanho que não é o escolhido não conta nem é cobrada.
    expect(
      resolveSelection(calabresa, [
        { groupId: 'pz-tamanho', optionIds: ['pz-broto'] },
        { groupId: 'pz-sabores-grande', optionIds: ['camarao'] },
        { groupId: 'pz-massa', optionIds: ['tradicional'] }
      ])
    ).toMatchObject({ unitPrice: 30 });
  });

  it('os grupos montados passam pela limpeza do servidor sem perder nada', () => {
    for (const product of menu().filter((item) => item.sizePrices)) {
      expect(sanitizeOptionGroups(product.optionGroups, newId)).toEqual(product.optionGroups);
    }
  });

  it('item comum na categoria de pizza e itens de outras categorias ficam como estão', () => {
    const coca = find('coca');
    expect(coca.optionGroups).toBeUndefined();
    expect(coca.price).toBe(12);
    // Sabor que saiu da categoria de pizza perde os preços por tamanho e os grupos montados.
    const [moved] = compilePizzaMenu(
      [{ ...find('calabresa'), category: 'Bebidas' }],
      [{ name: 'Pizzas', pizza: config }]
    );
    expect(moved.sizePrices).toBeUndefined();
    expect(moved.optionGroups).toEqual([]);
  });

  it('a categoria guarda a pizza ao salvar e descarta o que não serve', () => {
    const [category] = sanitizeCategories(
      [
        {
          name: 'Pizzas',
          pizza: {
            sizes: [
              { id: 'g', name: 'Grande', slices: '8', maxFlavors: 9, pricing: 'qualquer' },
              { name: '' },
              { id: 'g2', name: 'grande' }
            ],
            crusts: {
              min: 1,
              items: [{ id: 'c', name: 'Catupiry', prices: { g: '10,50', x: 3 } }, { name: 'Sem preço' }]
            }
          }
        }
      ],
      'loja',
      newId
    );
    expect(category.pizza).toEqual({
      sizes: [{ id: 'g', name: 'Grande', slices: 8, maxFlavors: 4, pricing: 'highest' }],
      crusts: { min: 1, max: 1, items: [{ id: 'c', name: 'Catupiry', prices: { g: 10.5 } }] }
    });
    expect(sanitizePizzaConfig({ sizes: [] }, newId)).toBeUndefined();
  });
});

describe('sabores da biblioteca viram categoria de pizza', () => {
  const library: OptionLibraryGroup = {
    id: 'sabores',
    name: 'Sabores de pizza',
    sizes: ['Broto', 'Média', 'Grande', 'Combo'],
    options: [
      { id: 'a', name: 'Calabresa', price: 0, prices: { Broto: 25, Média: 39, Grande: 49, Combo: 0 } },
      { id: 'b', name: 'Camarão', price: 0, prices: { Média: 58, Grande: 74, Combo: 15 }, available: false }
    ]
  };
  const bordas: OptionLibraryGroup = {
    id: 'bordas',
    name: 'Bordas recheadas',
    sizes: ['Broto', 'Média', 'Grande', 'Combo'],
    options: [{ id: 'c', name: 'Catupiry', price: 0, prices: { Broto: 6, Média: 8, Grande: 10, Combo: 10 } }]
  };

  it('as colunas escolhidas viram tamanhos e cada opção vira um sabor com o preço da coluna', () => {
    const current = { sizes: [{ id: 'ja-existe', name: 'Grande', maxFlavors: 3, pricing: 'average' as const }] };
    const { config: result, flavors } = pizzaFromLibrary(library, ['Broto', 'Média', 'Grande'], bordas, newId, current);
    expect(result.sizes.map((size) => [size.name, size.slices, size.maxFlavors])).toEqual([
      ['Broto', 4, 1],
      ['Média', 6, 2],
      // Tamanho que a categoria já tinha continua igual (mesmo id: os sabores não perdem o preço).
      ['Grande', undefined, 3]
    ]);
    const [broto, media] = result.sizes;
    expect(flavors).toEqual([
      { name: 'Calabresa', sizePrices: { [broto.id]: 25, [media.id]: 39, 'ja-existe': 49 }, soldOut: false },
      { name: 'Camarão', sizePrices: { [media.id]: 58, 'ja-existe': 74 }, soldOut: true }
    ]);
    expect(result.crusts?.items[0]).toMatchObject({
      name: 'Catupiry',
      prices: { [broto.id]: 6, [media.id]: 8, 'ja-existe': 10 }
    });
  });

  it('o exemplo de pizzaria cria a categoria de pizza com os 9 sabores e as bordas', () => {
    const built = buildExamples(['pizzaria'], [], newId);
    const pizza = built.pizzaCategories.Pizzas;
    expect(pizza.sizes.map((size) => size.name)).toEqual(['Broto', 'Média', 'Grande']);
    expect(pizza.crusts?.items.map((item) => item.name)).toEqual(['Catupiry', 'Cheddar', 'Chocolate']);
    const flavors = built.products.filter((product) => product.category === 'Pizzas');
    expect(flavors).toHaveLength(9);
    expect(flavors.every((product) => product.optionGroups?.[0].id === 'pz-tamanho')).toBe(true);
    // As pizzas antigas por tamanho não entram mais no exemplo (continuam como modelo de produto).
    expect(built.products.some((product) => product.name.startsWith('Pizza Grande'))).toBe(false);
  });
});
