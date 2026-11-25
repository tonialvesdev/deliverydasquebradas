import { describe, expect, it } from 'vitest';
import type { MenuProduct, OptionLibraryGroup, ProductOptionGroup } from '../types';
import { itemConsumption } from './estoque';
import { buildExamples, buildTemplate, examplePhotoFor, PRODUCT_TEMPLATES, SEGMENTS } from './modelosCardapio';
import { applyOptionLibrary, sanitizeOptionLibrary } from './optionLibrary';
import { selectionFromOptions } from './pedirDeNovo';
import {
  defaultSelection,
  groupVisible,
  itemDetails,
  resolveSelection,
  sanitizeOptionGroups,
  startingPrice
} from './productOptions';

let counter = 0;
const newId = () => `id-${++counter}`;

const produto = (groups: ProductOptionGroup[], price = 10): Pick<MenuProduct, 'name' | 'price' | 'optionGroups'> => ({
  name: 'Teste',
  price,
  optionGroups: groups
});
const opcoes = (...items: [string, number][]) => items.map(([id, price]) => ({ id, name: id, price }));

describe('quantidade por opção', () => {
  const adicionais: ProductOptionGroup = {
    id: 'add',
    name: 'Adicionais',
    min: 0,
    max: 5,
    pricing: 'sum',
    repeat: true,
    maxEach: 3,
    options: opcoes(['bacon', 5], ['cheddar', 4])
  };

  it('cobra cada unidade e grava a quantidade', () => {
    const result = resolveSelection(produto([adicionais]), [
      { groupId: 'add', optionIds: ['bacon', 'bacon', 'cheddar'] }
    ]);
    expect(result).toEqual({
      unitPrice: 24,
      options: [
        { groupId: 'add', group: 'Adicionais', optionId: 'bacon', name: 'bacon', price: 5, quantity: 2 },
        { groupId: 'add', group: 'Adicionais', optionId: 'cheddar', name: 'cheddar', price: 4 }
      ]
    });
    if ('options' in result) expect(itemDetails({ options: result.options })).toBe('Adicionais: 2x bacon, cheddar');
  });

  it('respeita o máximo de cada opção e o total do grupo', () => {
    expect(
      resolveSelection(produto([adicionais]), [{ groupId: 'add', optionIds: ['bacon', 'bacon', 'bacon', 'bacon'] }])
    ).toEqual({ error: expect.stringContaining('no máximo 3 de "bacon"') });
    expect(
      resolveSelection(produto([adicionais]), [
        { groupId: 'add', optionIds: ['bacon', 'bacon', 'bacon', 'cheddar', 'cheddar', 'cheddar'] }
      ])
    ).toEqual({ error: expect.stringContaining('no máximo 5') });
  });

  it('sem quantidade, repetir a mesma opção conta uma vez só', () => {
    const simples = { ...adicionais, repeat: undefined, maxEach: undefined };
    expect(resolveSelection(produto([simples]), [{ groupId: 'add', optionIds: ['bacon', 'bacon'] }])).toMatchObject({
      unitPrice: 15
    });
  });

  it('combo de 30 peças: exige exatamente 30 e "pedir de novo" recria as quantidades', () => {
    const pecas: ProductOptionGroup = {
      id: 'pecas',
      name: 'Peças',
      min: 30,
      max: 30,
      pricing: 'sum',
      repeat: true,
      maxEach: 10,
      options: opcoes(['uramaki', 0], ['hot', 0], ['niguiri', 0])
    };
    const ids = [...Array(10).fill('uramaki'), ...Array(10).fill('hot'), ...Array(9).fill('niguiri')];
    expect(resolveSelection(produto([pecas], 89.9), [{ groupId: 'pecas', optionIds: ids }])).toEqual({
      error: expect.stringContaining('escolha 30')
    });
    const certo = resolveSelection(produto([pecas], 89.9), [{ groupId: 'pecas', optionIds: [...ids, 'niguiri'] }]);
    expect(certo).toMatchObject({ unitPrice: 89.9 });
    if ('options' in certo) {
      const volta = selectionFromOptions(certo.options);
      expect(volta[0].optionIds).toHaveLength(30);
      expect(resolveSelection(produto([pecas], 89.9), volta)).toMatchObject({ unitPrice: 89.9 });
    }
    expect(startingPrice(produto([pecas], 89.9))).toBe(89.9);
  });
});

describe('faixa grátis', () => {
  const complementos: ProductOptionGroup = {
    id: 'comp',
    name: 'Complementos',
    min: 0,
    max: 8,
    pricing: 'sum',
    freeCount: 4,
    extraPrice: 2,
    options: opcoes(['granola', 0], ['banana', 0], ['ninho', 0], ['pacoca', 0], ['morango', 0], ['nutella', 6])
  };

  it('as 4 primeiras são grátis, depois R$ 2 cada; opção mais cara não entra na faixa grátis', () => {
    const quatro = ['granola', 'banana', 'ninho', 'pacoca'];
    expect(resolveSelection(produto([complementos], 20), [{ groupId: 'comp', optionIds: quatro }])).toMatchObject({
      unitPrice: 20
    });
    expect(
      resolveSelection(produto([complementos], 20), [{ groupId: 'comp', optionIds: [...quatro, 'morango'] }])
    ).toMatchObject({ unitPrice: 22 });
    // A Nutella (R$ 6) fica fora da faixa grátis e paga o preço dela.
    expect(
      resolveSelection(produto([complementos], 20), [{ groupId: 'comp', optionIds: [...quatro, 'nutella'] }])
    ).toMatchObject({ unitPrice: 26 });
  });
});

describe('grupo condicional', () => {
  const combo: ProductOptionGroup = {
    id: 'combo',
    name: 'Transformar em combo?',
    min: 0,
    max: 1,
    pricing: 'sum',
    options: opcoes(['sim', 15])
  };
  const bebida: ProductOptionGroup = {
    id: 'bebida',
    name: 'Bebida do combo',
    min: 1,
    max: 1,
    pricing: 'sum',
    showIf: { groupId: 'combo', optionIds: ['sim'] },
    options: opcoes(['coca', 0], ['suco', 4])
  };

  it('sem o combo, a bebida nem aparece nem é cobrada; com o combo, ela é obrigatória', () => {
    expect(groupVisible(bebida, [])).toBe(false);
    expect(resolveSelection(produto([combo, bebida], 25), [])).toMatchObject({ unitPrice: 25, options: [] });
    // Bebida marcada sem o combo é ignorada (o grupo está escondido).
    expect(resolveSelection(produto([combo, bebida], 25), [{ groupId: 'bebida', optionIds: ['suco'] }])).toMatchObject({
      unitPrice: 25,
      options: []
    });
    expect(resolveSelection(produto([combo, bebida], 25), [{ groupId: 'combo', optionIds: ['sim'] }])).toEqual({
      error: expect.stringContaining('Bebida do combo')
    });
    expect(
      resolveSelection(produto([combo, bebida], 25), [
        { groupId: 'combo', optionIds: ['sim'] },
        { groupId: 'bebida', optionIds: ['suco'] }
      ])
    ).toMatchObject({ unitPrice: 44 });
    expect(startingPrice(produto([combo, bebida], 25))).toBe(25);
    expect(defaultSelection(produto([combo, bebida])).find((item) => item.groupId === 'bebida')?.optionIds).toEqual([]);
  });

  it('a condição só sobrevive à limpeza se apontar para um grupo anterior e opções que existem', () => {
    const limpos = sanitizeOptionGroups([combo, bebida], newId)!;
    expect(limpos[1].showIf).toEqual({ groupId: 'combo', optionIds: ['sim'] });
    const invertidos = sanitizeOptionGroups([bebida, combo], newId)!;
    expect(invertidos[0].showIf).toBeUndefined();
  });
});

describe('biblioteca de complementos', () => {
  const library: OptionLibraryGroup[] = sanitizeOptionLibrary(
    [
      {
        id: 'sabores',
        name: 'Sabores de pizza',
        sizes: ['Média', 'Grande'],
        options: [
          { id: 'calabresa', name: 'Calabresa', price: 39, prices: { Média: 39, Grande: 49 } },
          { id: 'camarao', name: 'Camarão', price: 58, prices: { Média: 58, Grande: 74 } }
        ]
      }
    ],
    newId
  );

  it('copia as opções da lista com o preço da coluna e mantém os ids', () => {
    const [pizza] = applyOptionLibrary(
      [
        produto(
          [
            {
              id: 'g1',
              name: 'Sabores',
              min: 1,
              max: 2,
              pricing: 'highest',
              options: [],
              libraryId: 'sabores',
              librarySize: 'Grande'
            }
          ],
          0
        )
      ],
      library
    );
    expect(pizza.optionGroups![0].options).toEqual([
      { id: 'calabresa', name: 'Calabresa', price: 49 },
      { id: 'camarao', name: 'Camarão', price: 74 }
    ]);
    expect(resolveSelection(pizza, [{ groupId: 'g1', optionIds: ['calabresa', 'camarao'] }])).toMatchObject({
      unitPrice: 74
    });
  });

  it('pausar na biblioteca pausa em todos os produtos; lista apagada deixa as opções para editar à mão', () => {
    const pausada = library.map((group) => ({
      ...group,
      options: group.options.map((option) => (option.id === 'camarao' ? { ...option, available: false } : option))
    }));
    const grupos: ProductOptionGroup[] = [
      {
        id: 'a',
        name: 'Pizza 1',
        min: 1,
        max: 1,
        pricing: 'sum',
        options: [],
        libraryId: 'sabores',
        librarySize: 'Média'
      },
      {
        id: 'b',
        name: 'Pizza 2',
        min: 1,
        max: 1,
        pricing: 'sum',
        options: [],
        libraryId: 'sabores',
        librarySize: 'Média'
      }
    ];
    const [combo] = applyOptionLibrary([produto(grupos, 89.9)], pausada);
    expect(combo.optionGroups!.map((group) => group.options[1].available)).toEqual([false, false]);
    const [solto] = applyOptionLibrary([combo], []);
    expect(solto.optionGroups![0].libraryId).toBeUndefined();
    expect(solto.optionGroups![0].options).toHaveLength(2);
  });
});

describe('estoque com quantidade', () => {
  it('2x bacon baixa a ficha do bacon duas vezes, vezes a quantidade do item', () => {
    const consumo = itemConsumption(
      {
        productId: 'x',
        name: 'X-Bacon',
        quantity: 2,
        unitPrice: 30,
        total: 60,
        options: [{ groupId: 'add', group: 'Adicionais', optionId: 'bacon', name: 'Bacon', price: 5, quantity: 2 }]
      },
      [
        {
          id: 'option:x:bacon',
          businessId: 'b',
          updatedAt: '',
          productId: 'x',
          optionId: 'bacon',
          lines: [{ ingredientId: 'bacon-kg', quantity: 0.03 }]
        }
      ]
    );
    expect(consumo.lines).toEqual([{ ingredientId: 'bacon-kg', quantity: 0.12 }]);
  });
});

describe('exemplos de cardápio', () => {
  it('cada tipo de loja tem pelo menos 3 produtos, e todos passam pela validação do servidor', () => {
    for (const segment of SEGMENTS) {
      const built = buildExamples([segment.id], [], newId);
      expect(built.products.length).toBeGreaterThanOrEqual(3);
      for (const product of built.products) {
        // O servidor limpa os grupos e aplica a biblioteca: nada pode cair no caminho.
        const groups = sanitizeOptionGroups(product.optionGroups, newId);
        expect(groups?.length ?? 0).toBe(product.optionGroups?.length ?? 0);
        const [saved] = applyOptionLibrary([{ ...product, optionGroups: groups }], built.library);
        // A escolha mínima (a primeira opção de cada grupo obrigatório, repetida se preciso) fecha o pedido.
        const selection = (saved.optionGroups ?? []).map((group) => ({
          groupId: group.id,
          optionIds: group.showIf
            ? []
            : group.repeat
              ? Array.from(
                  { length: group.min },
                  (_, index) => group.options[Math.floor(index / (group.maxEach ?? group.max))].id
                )
              : group.options.slice(0, group.min).map((option) => option.id)
        }));
        const result = resolveSelection(saved, selection);
        expect(result, `${segment.label}: ${product.name}`).not.toHaveProperty('error');
        if ('unitPrice' in result) expect(result.unitPrice).toBeGreaterThanOrEqual(startingPrice(saved));
        expect(startingPrice(saved)).toBeGreaterThan(0);
      }
    }
  });

  it('combo de pizza: sabores no preço do combo, especiais com acréscimo, borda e adicionais em cada pizza', () => {
    const built = buildExamples(['pizzaria'], [], newId);
    const combo = built.products.find((product) => product.name.startsWith('Combo 2 Pizzas'))!;
    const groups = combo.optionGroups!;
    expect(groups.map((group) => `${group.section} · ${group.name}`)).toEqual([
      'Pizza 1 · Sabores',
      'Pizza 1 · Borda',
      'Pizza 1 · Adicionais',
      'Pizza 2 · Sabores',
      'Pizza 2 · Borda',
      'Pizza 2 · Adicionais',
      'Bebida · Refrigerante 2L'
    ]);
    // A borda é sempre perguntada em cada pizza: nada vem marcado e "Sem borda" é uma resposta.
    expect(groups[1]).toMatchObject({ min: 1, max: 1, ask: true });
    expect(groups[1].options[0].name).toBe('Sem borda');
    const id = (group: ProductOptionGroup, name: string) => group.options.find((option) => option.name === name)!.id;
    const semBorda2 = [
      { groupId: groups[0].id, optionIds: [id(groups[0], 'Calabresa'), id(groups[0], 'Pepperoni')] },
      { groupId: groups[1].id, optionIds: [id(groups[1], 'Catupiry')] },
      { groupId: groups[2].id, optionIds: [id(groups[2], 'Bacon')] },
      { groupId: groups[3].id, optionIds: [id(groups[3], 'Mussarela')] },
      { groupId: groups[6].id, optionIds: [id(groups[6], 'Coca-Cola Zero 2L')] }
    ];
    // Sem responder a borda da pizza 2, não fecha.
    expect(resolveSelection(combo, semBorda2)).toHaveProperty('error');
    const result = resolveSelection(combo, [
      ...semBorda2,
      { groupId: groups[4].id, optionIds: [id(groups[4], 'Sem borda')] }
    ]);
    // 89,90 + Pepperoni (+8) + borda Catupiry (+10) + Bacon (+5) + Coca Zero (+2).
    expect(result).toMatchObject({ unitPrice: 114.9 });
    expect(defaultSelection(combo).find((item) => item.groupId === groups[1].id)?.optionIds).toEqual([]);
  });

  it('reaproveita listas e não duplica a biblioteca ao adicionar de novo', () => {
    const primeira = buildExamples(['pizzaria', 'acai'], [], newId);
    const segunda = buildExamples(['pizzaria'], primeira.library, newId);
    expect(segunda.library).toHaveLength(primeira.library.length);
  });

  it('todo modelo de produto monta os grupos', () => {
    expect(PRODUCT_TEMPLATES.length).toBeGreaterThanOrEqual(15);
    for (const template of PRODUCT_TEMPLATES) {
      const built = buildTemplate(template.id, [], newId);
      expect(built?.product.optionGroups?.length, template.id).toBeGreaterThan(0);
    }
  });
});

describe('fotos dos exemplos', () => {
  it('todo produto de exemplo tem foto, e o arquivo existe com licença livre registrada', async () => {
    const { existsSync, readFileSync } = await import('node:fs');
    const fontes = JSON.parse(readFileSync('public/exemplos-cardapio/fontes.json', 'utf8')) as Record<
      string,
      { licenca: string }
    >;
    const built = buildExamples(
      SEGMENTS.map((segment) => segment.id),
      [],
      newId
    );
    for (const product of built.products) {
      const foto = built.photos[product.id];
      expect(foto, product.name).toMatch(/^\/exemplos-cardapio\/[a-z0-9-]+\.webp$/);
      expect(existsSync(`public${foto}`), foto).toBe(true);
      const nome = foto.replace('/exemplos-cardapio/', '').replace('.webp', '');
      expect(fontes[nome]?.licenca.toLowerCase(), nome).toMatch(/^(cc0|public domain|pdm)/);
    }
  });
});

describe('fotos de exemplo para produtos que já existem', () => {
  it('acha pelo nome, sem ligar para acento, maiúscula ou espaço a mais', () => {
    expect(examplePhotoFor('pizza grande (8 fatias)')).toBe('/exemplos-cardapio/pizza-grande.webp');
    expect(examplePhotoFor('ACAI  500 ML')).toBe('/exemplos-cardapio/acai-500.webp');
    expect(examplePhotoFor('Pizza do chef')).toBeUndefined();
  });
});
