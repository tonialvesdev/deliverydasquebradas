import { describe, expect, it } from 'vitest';
import type { MenuProduct } from '../types';
import {
  defaultSelection,
  groupRule,
  itemDetails,
  itemLabel,
  lineKey,
  resolveSelection,
  sanitizeOptionGroups
} from './productOptions';

let seq = 0;
const novoId = () => `id-${++seq}`;

const pizza: Pick<MenuProduct, 'name' | 'price' | 'optionGroups'> = {
  name: 'Pizza',
  price: 10,
  optionGroups: [
    {
      id: 'tam',
      name: 'Tamanho',
      min: 1,
      max: 1,
      pricing: 'sum',
      options: [
        { id: 'm', name: 'Média', price: 30 },
        { id: 'g', name: 'Grande', price: 40 }
      ]
    },
    {
      id: 'sab',
      name: 'Sabores',
      min: 1,
      max: 2,
      pricing: 'highest',
      options: [
        { id: 'cal', name: 'Calabresa', price: 0 },
        { id: 'cam', name: 'Camarão', price: 15 },
        { id: 'esg', name: 'Esgotado', price: 0, available: false }
      ]
    },
    {
      id: 'add',
      name: 'Adicionais',
      min: 0,
      max: 3,
      pricing: 'sum',
      options: [
        { id: 'bac', name: 'Bacon', price: 4 },
        { id: 'che', name: 'Cheddar', price: 3.5 }
      ]
    }
  ]
};

describe('complementos', () => {
  it('soma o tamanho, cobra o sabor mais caro e soma os adicionais', () => {
    const resultado = resolveSelection(pizza, [
      { groupId: 'tam', optionIds: ['g'] },
      { groupId: 'sab', optionIds: ['cal', 'cam'] },
      { groupId: 'add', optionIds: ['bac', 'che'] }
    ]);
    expect(resultado).toMatchObject({ unitPrice: 10 + 40 + 15 + 7.5 });
    if ('options' in resultado)
      expect(resultado.options.map((o) => o.name)).toEqual(['Grande', 'Calabresa', 'Camarão', 'Bacon', 'Cheddar']);
  });

  it('média no meio a meio', () => {
    const media = {
      ...pizza,
      optionGroups: pizza.optionGroups!.map((g) => (g.id === 'sab' ? { ...g, pricing: 'average' as const } : g))
    };
    expect(
      resolveSelection(media, [
        { groupId: 'tam', optionIds: ['m'] },
        { groupId: 'sab', optionIds: ['cal', 'cam'] }
      ])
    ).toMatchObject({ unitPrice: 10 + 30 + 7.5 });
  });

  it('recusa escolha obrigatória faltando, acima do máximo, indisponível ou inventada', () => {
    expect(resolveSelection(pizza, [{ groupId: 'sab', optionIds: ['cal'] }])).toMatchObject({
      error: expect.stringContaining('Tamanho')
    });
    expect(
      resolveSelection(pizza, [
        { groupId: 'tam', optionIds: ['m', 'g'] },
        { groupId: 'sab', optionIds: ['cal'] }
      ])
    ).toMatchObject({ error: expect.stringContaining('no máximo 1') });
    expect(
      resolveSelection(pizza, [
        { groupId: 'tam', optionIds: ['m'] },
        { groupId: 'sab', optionIds: ['esg'] }
      ])
    ).toMatchObject({ error: expect.stringContaining('não está mais disponível') });
    expect(
      resolveSelection(pizza, [
        { groupId: 'tam', optionIds: ['xx'] },
        { groupId: 'sab', optionIds: ['cal'] }
      ])
    ).toMatchObject({ error: expect.any(String) });
    expect(
      resolveSelection(pizza, [
        { groupId: 'tam', optionIds: ['m'] },
        { groupId: 'sab', optionIds: ['cal'] },
        { groupId: 'sumiu', optionIds: ['a'] }
      ])
    ).toMatchObject({ error: expect.stringContaining('mudaram') });
  });

  it('opção repetida conta uma vez só', () => {
    expect(
      resolveSelection(pizza, [
        { groupId: 'tam', optionIds: ['m', 'm'] },
        { groupId: 'sab', optionIds: ['cal'] }
      ])
    ).toMatchObject({ unitPrice: 40 });
  });

  it('produto sem complementos mantém o preço', () => {
    expect(resolveSelection({ name: 'Refri', price: 6 }, undefined)).toEqual({ options: [], unitPrice: 6 });
  });

  it('limpa os grupos do gestor de cardápio', () => {
    const grupos = sanitizeOptionGroups(
      [
        {
          name: ' Tamanho ',
          min: 5,
          max: 9,
          options: [
            { name: 'P', price: '12,5' },
            { name: '', price: 1 },
            { name: 'G', price: -3 }
          ]
        },
        { name: 'Vazio', options: [] },
        { name: '', options: [{ name: 'x' }] }
      ],
      novoId
    );
    expect(grupos).toHaveLength(1);
    expect(grupos![0]).toMatchObject({
      name: 'Tamanho',
      min: 2,
      max: 2,
      pricing: 'sum',
      options: [
        { name: 'P', price: 12.5 },
        { name: 'G', price: 0 }
      ]
    });
    expect(sanitizeOptionGroups('lixo', novoId)).toBeUndefined();
    expect(sanitizeOptionGroups([], novoId)).toBeUndefined();
  });

  it('textos de regra, escolha inicial, chave da linha e detalhes', () => {
    expect(groupRule({ min: 1, max: 1 })).toBe('Escolha 1');
    expect(groupRule({ min: 0, max: 3 })).toBe('Até 3 (opcional)');
    expect(groupRule({ min: 1, max: 2 })).toBe('Escolha de 1 a 2');
    expect(defaultSelection(pizza)).toEqual([
      { groupId: 'tam', optionIds: ['m'] },
      { groupId: 'sab', optionIds: [] },
      { groupId: 'add', optionIds: [] }
    ]);
    expect(
      lineKey(
        'p',
        [
          { groupId: 'b', optionIds: ['2', '1'] },
          { groupId: 'a', optionIds: ['x'] }
        ],
        ' Sem cebola '
      )
    ).toBe('p|a:x|b:1,2|obs:sem cebola');
    expect(lineKey('p', [{ groupId: 'a', optionIds: [] }])).toBe('p');
    const item = {
      name: 'Pizza',
      options: [
        { groupId: 'tam', group: 'Tamanho', optionId: 'g', name: 'Grande', price: 40 },
        { groupId: 'sab', group: 'Sabores', optionId: 'a', name: 'Calabresa', price: 0 },
        { groupId: 'sab', group: 'Sabores', optionId: 'b', name: 'Camarão', price: 15 }
      ],
      note: 'sem cebola'
    };
    expect(itemDetails(item)).toBe('Tamanho: Grande · Sabores: Calabresa / Camarão · Obs.: sem cebola');
    expect(itemLabel({ name: 'Refri' })).toBe('Refri');
  });
});

describe('preço a partir de', () => {
  it('soma a escolha obrigatória mais barata e ignora as opcionais', async () => {
    const { startingPrice, hasRequiredChoice } = await import('./productOptions');
    expect(startingPrice(pizza)).toBe(10 + 30 + 0);
    expect(
      startingPrice({
        price: 0,
        optionGroups: [
          {
            id: 't',
            name: 'Tamanho',
            min: 1,
            max: 1,
            pricing: 'sum',
            options: [
              { id: 'a', name: 'P', price: 25, available: false },
              { id: 'b', name: 'M', price: 35 }
            ]
          }
        ]
      })
    ).toBe(35);
    expect(startingPrice({ price: 8 })).toBe(8);
    expect(hasRequiredChoice(pizza)).toBe(true);
    expect(
      hasRequiredChoice({ optionGroups: [{ id: 'x', name: 'Extras', min: 0, max: 2, pricing: 'sum', options: [] }] })
    ).toBe(false);
  });
});
