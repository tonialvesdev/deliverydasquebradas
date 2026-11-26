import { describe, expect, it } from 'vitest';
import type { MenuProduct, ProductPizza } from '../types';
import { buildExamples } from './modelosCardapio';
import { compilePizzaMenu, pizzaFromGroups, sanitizeProductPizza } from './pizza';
import { defaultSelection, resolveSelection, sanitizeOptionGroups, startingPrice } from './productOptions';

let seq = 0;
const newId = () => `id-${++seq}`;

type Item = Omit<MenuProduct, 'businessId'>;
const pizza = (id: string, sizes: [string, number, number][], extra: Partial<Item> = {}, lists = {}): Item => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  description: '',
  category: 'Pizzas',
  price: 0,
  available: true,
  pizza: {
    sizes: sizes.map(([name, price, maxFlavors]) => ({ id: `${id}-${name}`, name, price, maxFlavors })),
    ...lists
  } as ProductPizza,
  ...extra
});

const listas = {
  crusts: { min: 1, max: 1, items: [{ id: 'catupiry', name: 'Catupiry', price: 10 }] },
  complements: {
    min: 1,
    max: 1,
    items: [
      { id: 'tradicional', name: 'Massa tradicional', price: 0 },
      { id: 'integral', name: 'Massa integral', price: 3 }
    ]
  },
  extras: {
    min: 0,
    max: 2,
    items: [
      { id: 'bacon', name: 'Bacon', price: 5 },
      { id: 'cheddar', name: 'Cheddar', price: 4, soldOut: true }
    ]
  }
};

const menu = () =>
  compilePizzaMenu<Item>([
    pizza(
      'calabresa',
      [
        ['25 cm', 30, 1],
        ['35 cm', 50, 2],
        ['45 cm', 70, 3]
      ],
      {},
      listas
    ),
    pizza('camarao', [
      ['35 CM', 74, 2],
      ['45 cm', 90, 3]
    ]),
    pizza('mussarela', [['35 cm', 48, 2]], { soldOut: true }),
    pizza('doce', [['35 cm', 60, 2]], { category: 'Pizzas doces' }),
    { id: 'coca', name: 'Coca', description: '', category: 'Pizzas', price: 12, available: true }
  ]);
const find = (id: string) => menu().find((item) => item.id === id)!;

describe('pizza com tamanhos, bordas, complementos e adicionais digitados nela', () => {
  it('monta o tamanho, o meio a meio pelos tamanhos de mesmo nome e as listas com mínimo e máximo', () => {
    const calabresa = find('calabresa');
    expect(calabresa.price).toBe(0);
    expect(calabresa.optionGroups!.map((group) => `${group.id} ${group.min}-${group.max}`)).toEqual([
      'pz-tamanho 1-1',
      'pz-sabores-calabresa-35 cm 0-1',
      'pz-sabores-calabresa-45 cm 0-1',
      'pz-borda 1-1',
      'pz-complementos 1-1',
      'pz-adicionais 0-2'
    ]);
    // Meio a meio só com pizzas da mesma categoria que têm o tamanho (sem diferença de maiúsculas).
    const meio = calabresa.optionGroups![1];
    expect(meio.name).toBe('Meio a meio com');
    expect(meio.options.map((option) => [option.id, option.price, option.available !== false])).toEqual([
      ['camarao', 74, true],
      ['mussarela', 48, false]
    ]);
    expect(calabresa.optionGroups![2].name).toBe('Outros sabores');
    // Borda: sempre perguntada, uma por pizza, com "Sem borda" como resposta.
    const borda = calabresa.optionGroups![3];
    expect(borda).toMatchObject({ name: 'Borda', ask: true, perUnit: true });
    expect(borda.options.map((option) => option.name)).toEqual(['Sem borda', 'Catupiry']);
    expect(defaultSelection(calabresa).find((item) => item.groupId === 'pz-borda')?.optionIds).toEqual([]);
    expect(startingPrice(calabresa)).toBe(30);
  });

  it('cobra pelo sabor mais caro mais borda, complemento e adicionais', () => {
    const result = resolveSelection(find('calabresa'), [
      { groupId: 'pz-tamanho', optionIds: ['pz-calabresa-35 cm'] },
      { groupId: 'pz-sabores-calabresa-35 cm', optionIds: ['camarao'] },
      { groupId: 'pz-borda', optionIds: ['catupiry'] },
      { groupId: 'pz-complementos', optionIds: ['integral'] },
      { groupId: 'pz-adicionais', optionIds: ['bacon'] }
    ]);
    expect(result).toMatchObject({ unitPrice: 74 + 10 + 3 + 5 });
    // A pizza do item mais cara que a outra: não soma nada.
    expect(
      resolveSelection(find('camarao'), [
        { groupId: 'pz-tamanho', optionIds: ['pz-camarao-35 CM'] },
        { groupId: 'pz-sabores-camarao-35 CM', optionIds: ['calabresa'] }
      ])
    ).toMatchObject({ unitPrice: 74 });
  });

  it('confere o que o cliente manda: complemento obrigatório, adicional esgotado, tamanho não escolhido', () => {
    const calabresa = find('calabresa');
    expect(resolveSelection(calabresa, [{ groupId: 'pz-tamanho', optionIds: ['pz-calabresa-35 cm'] }])).toHaveProperty(
      'error'
    );
    expect(
      resolveSelection(calabresa, [
        { groupId: 'pz-tamanho', optionIds: ['pz-calabresa-35 cm'] },
        { groupId: 'pz-complementos', optionIds: ['tradicional'] },
        { groupId: 'pz-adicionais', optionIds: ['cheddar'] }
      ])
    ).toHaveProperty('error');
    // Sem responder a borda, não fecha.
    const semBorda = [
      { groupId: 'pz-tamanho', optionIds: ['pz-calabresa-25 cm'] },
      { groupId: 'pz-sabores-calabresa-35 cm', optionIds: ['camarao'] },
      { groupId: 'pz-complementos', optionIds: ['tradicional'] }
    ];
    expect(resolveSelection(calabresa, semBorda)).toHaveProperty('error');
    // Meio a meio de outro tamanho não conta nem é cobrado.
    expect(
      resolveSelection(calabresa, [...semBorda, { groupId: 'pz-borda', optionIds: ['pz-sem-borda'] }])
    ).toMatchObject({ unitPrice: 30 });
  });

  it('os grupos montados passam pela limpeza do servidor, e o que não é pizza fica como está', () => {
    for (const product of menu().filter((item) => item.pizza))
      expect(sanitizeOptionGroups(product.optionGroups, newId)).toEqual(product.optionGroups);
    expect(find('coca').price).toBe(12);
    expect(find('coca').optionGroups).toBeUndefined();
    // Pizza de outra categoria não entra no meio a meio.
    expect(find('doce').optionGroups!.map((group) => group.id)).toEqual(['pz-tamanho']);
  });

  it('limpa a pizza vinda do painel: tamanho precisa de nome e preço, listas descartam linha vazia', () => {
    expect(
      sanitizeProductPizza(
        {
          sizes: [
            { id: 'a', name: ' 35 cm ', price: '49.90', maxFlavors: 9 },
            { name: '35 CM', price: 10 },
            { name: '', price: 10 },
            { name: '45 cm', price: 0 }
          ],
          crusts: { min: 3, max: 5, items: [{ id: 'c', name: 'Catupiry', price: '8' }, { name: '' }] }
        },
        newId
      )
    ).toEqual({
      sizes: [{ id: 'a', name: '35 cm', price: 49.9, maxFlavors: 4 }],
      crusts: { min: 1, max: 1, items: [{ id: 'c', name: 'Catupiry', price: 8 }] }
    });
    expect(sanitizeProductPizza({ sizes: [{ name: '35 cm' }] }, newId)).toBeUndefined();
  });

  it('o exemplo de pizzaria cria 9 pizzas com Broto, Média e Grande e as bordas', () => {
    const built = buildExamples(['pizzaria'], [], newId);
    expect(built.pizzaCategories).toEqual(['Pizzas']);
    const pizzas = built.products.filter((product) => product.category === 'Pizzas');
    expect(pizzas).toHaveLength(9);
    const calabresa = pizzas.find((product) => product.name === 'Calabresa')!;
    expect(calabresa.pizza!.sizes.map((size) => `${size.name} ${size.price} ${size.maxFlavors}`)).toEqual([
      'Broto 25 1',
      'Média 39 2',
      'Grande 49 2'
    ]);
    expect(calabresa.pizza!.crusts!.items.map((item) => item.name)).toEqual(['Catupiry', 'Cheddar', 'Chocolate']);
    expect(calabresa.optionGroups![0].id).toBe('pz-tamanho');
    expect(built.products.some((product) => product.name.startsWith('Pizza Grande'))).toBe(false);
  });

  it('pizza antiga (item comum com Tamanho, Sabores, Borda e Adicionais) vira pizza com os mesmos preços', () => {
    const antiga = {
      price: 30,
      optionGroups: [
        {
          id: 't',
          name: 'Tamanho',
          min: 1,
          max: 1,
          pricing: 'sum' as const,
          options: [
            { id: 'p', name: 'Pequena', price: 0 },
            { id: 'g', name: 'Grande', price: 20, available: false }
          ]
        },
        {
          id: 's',
          name: 'Sabores',
          min: 1,
          max: 2,
          pricing: 'highest' as const,
          options: [{ id: 'x', name: 'X', price: 0 }]
        },
        {
          id: 'b',
          name: 'Borda',
          min: 0,
          max: 1,
          pricing: 'sum' as const,
          options: [
            { id: 'sb', name: 'Sem borda', price: 0 },
            { id: 'c', name: 'Catupiry', price: 8 }
          ]
        },
        {
          id: 'a',
          name: 'Adicionais',
          min: 0,
          max: 5,
          pricing: 'sum' as const,
          options: [{ id: 'bc', name: 'Bacon', price: 5 }]
        }
      ]
    };
    const convertida = pizzaFromGroups(antiga, newId)!;
    expect(convertida.sizes.map((size) => [size.name, size.price, size.maxFlavors, Boolean(size.soldOut)])).toEqual([
      ['Pequena', 30, 2, false],
      ['Grande', 50, 2, true]
    ]);
    expect(convertida.crusts).toMatchObject({ min: 1, max: 1, items: [{ name: 'Catupiry', price: 8 }] });
    expect(convertida.extras).toMatchObject({ min: 0, max: 1, items: [{ name: 'Bacon', price: 5 }] });
    expect(pizzaFromGroups({ price: 10, optionGroups: [] }, newId)).toBeUndefined();
  });

  it('borda vem obrigatória; desligada pela loja, fica opcional e sem a opção "Sem borda"', () => {
    const base = {
      sizes: [{ name: '35 cm', price: 50 }],
      crusts: { items: [{ id: 'c', name: 'Catupiry', price: 8 }] }
    };
    expect(sanitizeProductPizza(base, newId)?.crusts?.min).toBe(1);
    const opcional = sanitizeProductPizza({ ...base, crusts: { ...base.crusts, min: 0 } }, newId)!;
    expect(opcional.crusts?.min).toBe(0);
    const [produto] = compilePizzaMenu<Item>([pizza('simples', [['35 cm', 50, 1]], {}, { crusts: opcional.crusts })]);
    const borda = produto.optionGroups!.find((group) => group.id === 'pz-borda')!;
    expect(borda).toMatchObject({ min: 0, max: 1, perUnit: true });
    expect(borda.ask).toBeUndefined();
    expect(borda.options.map((option) => option.name)).toEqual(['Catupiry']);
    // Sem responder a borda, fecha normalmente.
    expect(
      resolveSelection(produto, [{ groupId: 'pz-tamanho', optionIds: [produto.optionGroups![0].options[0].id] }])
    ).toMatchObject({ unitPrice: 50 });
  });
});
