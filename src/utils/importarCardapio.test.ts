import { describe, expect, it } from 'vitest';
import type { MenuCatalogProduct } from '../services/menuCatalog';
import {
  duplicateKeys,
  MAX_CATALOG_PRODUCTS,
  MenuImportError,
  mergeImported,
  normalizeName,
  parseImportedMenu,
  parseModelJson,
  toPrice
} from './importarCardapio';
import { startingPrice } from './productOptions';

let counter = 0;
const newId = () => `id-${++counter}`;

describe('preço lido pela IA', () => {
  it('aceita número e texto em formato brasileiro ou inglês', () => {
    expect(toPrice(12.9)).toBe(12.9);
    expect(toPrice('R$ 12,90')).toBe(12.9);
    expect(toPrice('1.234,50')).toBe(1234.5);
    expect(toPrice('1,234.50')).toBe(1234.5);
    expect(toPrice('12.9')).toBe(12.9);
    expect(toPrice('0')).toBe(0);
  });

  it('recusa o que não é preço utilizável', () => {
    for (const value of [-5, NaN, Infinity, 'grátis', '', null, undefined, {}, [], 1e9, 5000.01, '-3,00'])
      expect(toPrice(value)).toBeNull();
  });

  it('arredonda para centavos', () => {
    expect(toPrice(10.005)).toBe(10.01);
    expect(toPrice('9,999')).toBe(10);
  });
});

describe('resposta da IA', () => {
  it('lê o JSON mesmo dentro de um bloco ```json', () => {
    expect(parseModelJson('```json\n{"products":[]}\n```')).toEqual({ products: [] });
  });

  it('JSON quebrado ou fora do formato vira MenuImportError', () => {
    expect(() => parseImportedMenu('{"products": [', newId)).toThrow(MenuImportError);
    expect(() => parseImportedMenu('isto não é JSON', newId)).toThrow(MenuImportError);
    expect(() => parseImportedMenu({ produtos: [] }, newId)).toThrow(MenuImportError);
    expect(() => parseImportedMenu(null, newId)).toThrow(MenuImportError);
    expect(() => parseImportedMenu([], newId)).toThrow(MenuImportError);
    expect(() => parseImportedMenu({ products: 'x' }, newId)).toThrow(MenuImportError);
  });

  it('valida cada item e descreve o que foi descartado', () => {
    const result = parseImportedMenu(
      {
        products: [
          { name: '  Pizza   Calabresa ', description: 'Calabresa e cebola', category: 'Pizzas', price: '42,00' },
          { name: 'Suco', description: '', category: 'Bebidas', price: -8 },
          { name: 'Combo gigante', description: '', category: 'Combos', price: 99999 },
          { name: 'Brinde', description: '', category: 'Outros', price: 0 },
          { name: '', description: '', category: 'Pizzas', price: 10 },
          { name: 'Calzone', description: '', category: 'pizzas', price: 4 },
          { name: 'Refri', description: '', category: 'Bebidas', price: 'abc' },
          'lixo',
          null,
          42
        ],
        notes: ['Página 2 cortada.', '', 7]
      },
      newId
    );
    expect(result.products.map((item) => [item.name, item.price, item.category])).toEqual([
      ['Pizza Calabresa', 42, 'Pizzas'],
      ['Calzone', 4, 'Pizzas']
    ]);
    expect(result.discarded.map((item) => item.name)).toEqual(
      expect.arrayContaining(['Suco', 'Combo gigante', 'Brinde', 'Refri', '(sem nome)'])
    );
    expect(result.discarded.every((item) => item.reason.length > 0)).toBe(true);
    expect(result.notes).toEqual(['Página 2 cortada.']);
  });

  it('tamanhos: preço zero vale quando vem de uma escolha obrigatória', () => {
    const { products, discarded } = parseImportedMenu(
      {
        products: [
          {
            name: 'Pizza Portuguesa',
            description: '',
            category: 'Pizzas',
            price: 0,
            optionGroups: [
              {
                name: 'Tamanho',
                min: 1,
                max: 1,
                pricing: 'sum',
                options: [
                  { name: 'Média', price: 40 },
                  { name: 'Grande', price: '52,00' },
                  { name: 'Gigante', price: -1 },
                  { name: '', price: 9 }
                ]
              }
            ]
          }
        ]
      },
      newId
    );
    expect(discarded).toEqual([]);
    expect(products).toHaveLength(1);
    const [group] = products[0].optionGroups!;
    expect(group.options.map((option) => [option.name, option.price])).toEqual([
      ['Média', 40],
      ['Grande', 52]
    ]);
    expect(startingPrice(products[0])).toBe(40);
  });

  it('grupo sem opções válidas some e o item sem preço é descartado', () => {
    const { products, discarded } = parseImportedMenu(
      {
        products: [
          {
            name: 'Pizza',
            description: '',
            category: 'Pizzas',
            price: 0,
            optionGroups: [{ name: 'Tamanho', min: 1, max: 1, pricing: 'sum', options: [{ name: 'M', price: 'caro' }] }]
          }
        ]
      },
      newId
    );
    expect(products).toEqual([]);
    expect(discarded).toHaveLength(1);
  });

  it('ajusta mínimo e máximo dos grupos e ignora tipo de preço inventado', () => {
    const { products } = parseImportedMenu(
      {
        products: [
          {
            name: 'Hambúrguer',
            description: '',
            category: 'Lanches',
            price: 25,
            optionGroups: [
              {
                name: 'Adicionais',
                min: 9,
                max: 99,
                pricing: 'dobro',
                options: [
                  { name: 'Bacon', price: 4 },
                  { name: 'Ovo', price: 3 }
                ]
              }
            ]
          }
        ]
      },
      newId
    );
    expect(products[0].optionGroups![0]).toMatchObject({ min: 2, max: 2, pricing: 'sum' });
  });

  it('corta textos enormes e respeita o limite do catálogo', () => {
    const many = Array.from({ length: MAX_CATALOG_PRODUCTS + 5 }, (_, index) => ({
      name: `Item ${index}`,
      description: 'x'.repeat(2000),
      category: 'Geral',
      price: 10
    }));
    const { products, discarded } = parseImportedMenu({ products: many }, newId);
    expect(products).toHaveLength(MAX_CATALOG_PRODUCTS);
    expect(products[0].description).toHaveLength(500);
    expect(discarded).toHaveLength(5);
  });
});

describe('mesclar com o cardápio atual', () => {
  const existing: MenuCatalogProduct[] = [
    { id: 'a', name: 'Pizza Calabresa', description: '', category: 'Pizzas', price: 40, available: true },
    { id: 'b', name: 'Guaraná 2L', description: '', category: 'Bebidas', price: 10, available: false }
  ];
  const incoming = [
    { name: 'pizza  CALABRESA', description: '', category: 'Pizzas', price: 45 },
    { name: 'Pizza Portuguesa', description: 'Presunto', category: 'Pizzas', price: 46 },
    { name: 'Pizza Portuguesa', description: 'repetida na foto', category: 'Pizzas', price: 47 },
    { name: 'Guaraná 2L', description: '', category: 'Bebidas', price: 9 },
    { name: 'Pudim', description: '', category: 'Sobremesas', price: 12 }
  ];

  it('compara nomes sem acento, caixa ou espaços', () => {
    expect(normalizeName('  Açaí   Grande ')).toBe('acai grande');
  });

  it('não apaga nem altera o que existe e não duplica nomes', () => {
    const result = mergeImported(existing, incoming, newId);
    expect(result.products.slice(0, 2)).toEqual(existing);
    expect(result.products.map((item) => item.name)).toEqual([
      'Pizza Calabresa',
      'Guaraná 2L',
      'Pizza Portuguesa',
      'Pudim'
    ]);
    expect(result.added).toBe(2);
    expect(result.skipped.map((item) => item.name)).toEqual(['pizza  CALABRESA', 'Pizza Portuguesa', 'Guaraná 2L']);
    // O item que já existia fica com o preço e a disponibilidade de antes.
    expect(result.products.find((item) => item.id === 'b')).toMatchObject({ price: 10, available: false });
    expect(result.products.slice(2).every((item) => item.available && item.id.startsWith('id-'))).toBe(true);
  });

  it('importar duas vezes seguidas não cria duplicados', () => {
    const first = mergeImported(existing, incoming, newId);
    const second = mergeImported(first.products, incoming, newId);
    expect(second.added).toBe(0);
    expect(second.products).toHaveLength(first.products.length);
  });

  it('respeita o limite de produtos do catálogo', () => {
    const full: MenuCatalogProduct[] = Array.from({ length: MAX_CATALOG_PRODUCTS - 1 }, (_, index) => ({
      id: `p${index}`,
      name: `P${index}`,
      description: '',
      category: 'X',
      price: 1,
      available: true
    }));
    const result = mergeImported(full, incoming.slice(1), newId);
    expect(result.products).toHaveLength(MAX_CATALOG_PRODUCTS);
    expect(result.added).toBe(1);
    expect(result.overflow).toBe(2);
  });

  it('marca na prévia os itens que repetem um nome (do cardápio ou da própria lista)', () => {
    const keys = duplicateKeys(
      existing,
      incoming.map((item, index) => ({ key: String(index), name: item.name }))
    );
    expect([...keys].sort()).toEqual(['0', '2', '3']);
  });
});
