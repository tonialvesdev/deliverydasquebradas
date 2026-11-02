import { describe, expect, it } from 'vitest';
import type { MenuProduct, OrderItemOption } from '../types';
import {
  lastOrderOf,
  mergeCartLines,
  readLastOrder,
  rebuildCart,
  selectionFromOptions,
  unavailableText
} from './pedirDeNovo';
import { lineKey } from './productOptions';

const product = (changes: Partial<MenuProduct> & { id: string }): MenuProduct => ({
  businessId: 'b',
  name: 'Produto',
  description: '',
  category: 'Geral',
  price: 10,
  available: true,
  ...changes
});

const pizza = product({
  id: 'pizza',
  name: 'Pizza Calabresa',
  price: 0,
  optionGroups: [
    {
      id: 'tam',
      name: 'Tamanho',
      min: 1,
      max: 1,
      pricing: 'sum',
      options: [
        { id: 'm', name: 'Média', price: 40 },
        { id: 'g', name: 'Grande', price: 50 }
      ]
    },
    {
      id: 'add',
      name: 'Adicionais',
      min: 0,
      max: 2,
      pricing: 'sum',
      options: [
        { id: 'bacon', name: 'Bacon', price: 5 },
        { id: 'cheddar', name: 'Cheddar', price: 4, available: false }
      ]
    }
  ]
});
const suco = product({ id: 'suco', name: 'Suco de laranja', price: 8 });
const option = (groupId: string, optionId: string, price: number): OrderItemOption => ({
  groupId,
  group: groupId,
  optionId,
  name: optionId,
  price
});

describe('pedir de novo', () => {
  it('junta as opções do pedido por grupo', () => {
    expect(selectionFromOptions([option('add', 'bacon', 5), option('tam', 'g', 50), option('add', 'ovo', 3)])).toEqual([
      { groupId: 'add', optionIds: ['bacon', 'ovo'] },
      { groupId: 'tam', optionIds: ['g'] }
    ]);
    expect(selectionFromOptions(undefined)).toEqual([]);
  });

  it('refaz o carrinho com itens, complementos e observações', () => {
    const result = rebuildCart(
      [
        {
          productId: 'pizza',
          name: 'Pizza Calabresa',
          quantity: 2,
          unitPrice: 55,
          options: [option('tam', 'g', 50), option('add', 'bacon', 5)],
          note: 'sem cebola'
        },
        { productId: 'suco', name: 'Suco de laranja', quantity: 1, unitPrice: 8 }
      ],
      [pizza, suco]
    );
    expect(result.unavailable).toEqual([]);
    expect(result.repriced).toEqual([]);
    expect(result.lines).toEqual([
      {
        key: lineKey(
          'pizza',
          [
            { groupId: 'tam', optionIds: ['g'] },
            { groupId: 'add', optionIds: ['bacon'] }
          ],
          'sem cebola'
        ),
        productId: 'pizza',
        quantity: 2,
        options: [
          { groupId: 'tam', optionIds: ['g'] },
          { groupId: 'add', optionIds: ['bacon'] }
        ],
        note: 'sem cebola'
      },
      { key: lineKey('suco'), productId: 'suco', quantity: 1, options: [], note: '' }
    ]);
  });

  it('avisa o que saiu do cardápio, ficou indisponível ou teve complemento alterado', () => {
    const result = rebuildCart(
      [
        { productId: 'sumiu', name: 'Torta', quantity: 1, unitPrice: 12 },
        { productId: 'suco', name: 'Suco de laranja', quantity: 1, unitPrice: 8 },
        {
          productId: 'pizza',
          name: 'Pizza Calabresa',
          quantity: 1,
          unitPrice: 54,
          options: [option('tam', 'g', 50), option('add', 'cheddar', 4)]
        },
        {
          productId: 'pizza',
          name: 'Pizza Calabresa',
          quantity: 1,
          unitPrice: 40,
          options: [option('tam', 'gigante', 70)]
        }
      ],
      [pizza, { ...suco, available: false }]
    );
    expect(result.lines).toEqual([]);
    expect(result.unavailable.map((item) => item.name)).toEqual([
      'Torta',
      'Suco de laranja',
      'Pizza Calabresa',
      'Pizza Calabresa'
    ]);
    expect(unavailableText(result.unavailable)).toContain('Torta (não está mais disponível)');
    expect(unavailableText(result.unavailable)).toContain('Pizza Calabresa (os complementos mudaram ou acabaram)');
  });

  it('mistura itens disponíveis e indisponíveis', () => {
    const result = rebuildCart(
      [
        { productId: 'suco', name: 'Suco de laranja', quantity: 3, unitPrice: 8 },
        {
          productId: 'pizza',
          name: 'Pizza Calabresa',
          quantity: 1,
          unitPrice: 54,
          options: [option('tam', 'g', 50), option('add', 'cheddar', 4)]
        }
      ],
      [pizza, suco]
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({ productId: 'suco', quantity: 3 });
    expect(result.unavailable).toHaveLength(1);
  });

  it('avisa quando o preço mudou, e usa o preço de hoje', () => {
    const result = rebuildCart([{ productId: 'suco', name: 'Suco de laranja', quantity: 1, unitPrice: 6.5 }], [suco]);
    expect(result.lines).toHaveLength(1);
    expect(result.repriced).toEqual(['Suco de laranja']);
  });

  it('limita a quantidade e junta linhas iguais', () => {
    const result = rebuildCart(
      [
        { productId: 'suco', name: 'Suco', quantity: 40, unitPrice: 8 },
        { productId: 'suco', name: 'Suco', quantity: 40, unitPrice: 8 },
        { productId: 'suco', name: 'Suco', quantity: 0, unitPrice: 8 }
      ],
      [suco]
    );
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].quantity).toBe(50);
  });

  it('soma ao carrinho que já existe', () => {
    const current = [{ key: lineKey('suco'), productId: 'suco', quantity: 1, options: [], note: '' }];
    const added = rebuildCart(
      [
        { productId: 'suco', name: 'Suco', quantity: 2, unitPrice: 8 },
        { productId: 'pizza', name: 'Pizza', quantity: 1, unitPrice: 40, options: [option('tam', 'm', 40)] }
      ],
      [pizza, suco]
    ).lines;
    const merged = mergeCartLines(current, added);
    expect(merged.map((line) => [line.productId, line.quantity])).toEqual([
      ['suco', 3],
      ['pizza', 1]
    ]);
    expect(current[0].quantity).toBe(1);
  });
});

describe('último pedido guardado no navegador', () => {
  const order = {
    publicToken: 'tok-1',
    orderNumber: 2045,
    total: 63,
    createdAt: '2026-05-01T12:00:00.000Z',
    items: [{ productId: 'suco', name: 'Suco', quantity: 2, unitPrice: 8, total: 16, note: 'gelado' }],
    customerPhone: '11999999999'
  };

  it('guarda só o necessário (sem telefone nem endereço) e lê de volta', () => {
    const saved = lastOrderOf(order);
    expect(JSON.stringify(saved)).not.toContain('11999999999');
    expect(readLastOrder(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('dado estragado vira "nenhum pedido"', () => {
    for (const value of [
      null,
      'texto',
      42,
      {},
      { token: 'x' },
      { token: 'x', items: [] },
      { token: 'x', items: [{ productId: 1 }] },
      { token: '', items: [{ productId: 'a', name: 'A', quantity: 1 }] }
    ])
      expect(readLastOrder(value)).toBeNull();
  });

  it('descarta só os itens estragados', () => {
    const read = readLastOrder({
      token: 't',
      orderNumber: 'x',
      items: [
        { productId: 'a', name: 'A', quantity: 1, unitPrice: 5 },
        { productId: 'b', name: 'B', quantity: 0 },
        'lixo'
      ]
    });
    expect(read?.items).toHaveLength(1);
    expect(read?.orderNumber).toBe(0);
  });
});
