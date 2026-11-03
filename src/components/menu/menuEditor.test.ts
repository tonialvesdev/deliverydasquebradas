import { describe, expect, it } from 'vitest';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import {
  copyName,
  deleteCategory,
  duplicateCategory,
  duplicateProduct,
  moveInList,
  moveProduct,
  moveToCategory,
  saveCategory,
  type MenuState
} from './menuEditor';

const p = (id: string, category: string): MenuCatalogProduct => ({
  id,
  name: id,
  description: '',
  category,
  price: 10,
  available: true
});

const estado = (): MenuState => ({
  categories: [
    { id: 'c1', name: 'Pizzas' },
    { id: 'c2', name: 'Bebidas' }
  ],
  products: [p('calabresa', 'Pizzas'), p('suco', 'Bebidas'), p('mussarela', 'Pizzas'), p('coca', 'Bebidas')]
});

describe('categorias no gestor', () => {
  it('renomear leva os produtos junto e recusa nome repetido', () => {
    const next = saveCategory(estado(), { id: 'c1', name: ' Pizzas salgadas ' });
    if ('error' in next) throw new Error(next.error);
    expect(next.categories[0].name).toBe('Pizzas salgadas');
    expect(next.products.filter((item) => item.category === 'Pizzas salgadas').map((item) => item.id)).toEqual([
      'calabresa',
      'mussarela'
    ]);
    expect(saveCategory(estado(), { id: 'c1', name: 'bebidas' })).toEqual({
      error: 'Já existe a categoria "bebidas".'
    });
    expect(saveCategory(estado(), { id: 'novo', name: '  ' })).toEqual({ error: 'Dê um nome para a categoria.' });
  });

  it('nova categoria entra no fim, vazia', () => {
    const next = saveCategory(estado(), { id: 'c3', name: 'Doces' });
    if ('error' in next) throw new Error(next.error);
    expect(next.categories.map((item) => item.name)).toEqual(['Pizzas', 'Bebidas', 'Doces']);
    expect(next.products).toHaveLength(4);
  });

  it('excluir leva os produtos; duplicar copia a categoria e os produtos com nome livre', () => {
    expect(deleteCategory(estado(), 'c1').products.map((item) => item.id)).toEqual(['suco', 'coca']);
    const copia = duplicateCategory(estado(), 'c2');
    expect(copia.categories.map((item) => item.name)).toEqual(['Pizzas', 'Bebidas', 'Bebidas (cópia)']);
    const copiados = copia.products.filter((item) => item.category === 'Bebidas (cópia)');
    expect(copiados.map((item) => item.name)).toEqual(['suco', 'coca']);
    expect(copiados.every((item) => item.id !== 'suco' && item.id !== 'coca')).toBe(true);
    expect(copyName('Bebidas', ['Bebidas', 'Bebidas (cópia)'])).toBe('Bebidas (cópia 2)');
  });
});

describe('ordem', () => {
  it('move na lista por arrastar ou por passo, sem sair dos limites', () => {
    const lista = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(moveInList(lista, 'c', 'a').map((item) => item.id)).toEqual(['c', 'a', 'b']);
    expect(moveInList(lista, 'a', 'down').map((item) => item.id)).toEqual(['b', 'a', 'c']);
    expect(moveInList(lista, 'a', 'up')).toBe(lista);
  });

  it('reordena o produto só entre os da mesma categoria', () => {
    const next = moveProduct(estado().products, 'mussarela', 'up');
    expect(next.map((item) => item.id)).toEqual(['mussarela', 'suco', 'calabresa', 'coca']);
    expect(moveProduct(estado().products, 'coca', 'suco').map((item) => item.id)).toEqual([
      'calabresa',
      'coca',
      'mussarela',
      'suco'
    ]);
  });

  it('duplicar produto põe a cópia logo abaixo; mover de categoria manda para o fim dela', () => {
    expect(duplicateProduct(estado().products, 'suco').map((item) => item.name)).toEqual([
      'calabresa',
      'suco',
      'suco (cópia)',
      'mussarela',
      'coca'
    ]);
    const movidos = moveToCategory(estado().products, new Set(['calabresa']), 'Bebidas');
    expect(movidos.map((item) => `${item.id}:${item.category}`)).toEqual([
      'suco:Bebidas',
      'mussarela:Pizzas',
      'coca:Bebidas',
      'calabresa:Bebidas'
    ]);
  });
});
