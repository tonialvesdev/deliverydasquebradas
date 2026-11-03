import { describe, expect, it } from 'vitest';
import type { MenuProduct } from '../types';
import { categoryChangeSummary, menuChangeSummary } from './atividades';

const pizza: MenuProduct = {
  id: 'p1',
  businessId: 'b',
  name: 'Calabresa',
  description: '',
  category: 'Pizzas',
  price: 40,
  available: true
};

describe('registro do cardápio', () => {
  it('esgotar, liberar, foto e horário entram no registro', () => {
    expect(menuChangeSummary([pizza], [{ ...pizza, soldOut: true }])).toBe('Calabresa: esgotado');
    expect(menuChangeSummary([{ ...pizza, soldOut: true }], [pizza])).toBe('Calabresa: à venda de novo');
    expect(menuChangeSummary([pizza], [{ ...pizza, image: 'data:image/png;base64,AAA' }])).toBe('Calabresa: editado');
    expect(menuChangeSummary([pizza], [{ ...pizza, schedule: { days: [5], start: '18:00', end: '23:00' } }])).toBe(
      'Calabresa: editado'
    );
    expect(menuChangeSummary([pizza], [{ ...pizza }])).toBe('');
  });

  it('categorias: nova, removida, renomeada, pausada, horário e ordem', () => {
    const antes = [
      { id: 'a', name: 'Pizzas' },
      { id: 'b', name: 'Bebidas' },
      { id: 'c', name: 'Doces' }
    ];
    expect(categoryChangeSummary(antes, antes)).toBe('');
    expect(
      categoryChangeSummary(antes, [
        { id: 'a', name: 'Pizzas salgadas', paused: true },
        { id: 'b', name: 'Bebidas', schedule: { days: [1], start: '11:00', end: '15:00' } },
        { id: 'd', name: 'Lanches' }
      ])
    ).toBe(
      'categoria Pizzas → Pizzas salgadas · Pizzas salgadas: categoria pausada · Bebidas: horário ou canais alterados · categoria nova: Lanches · e mais 1'
    );
    expect(categoryChangeSummary(antes, [antes[1], antes[0], antes[2]])).toBe('ordem das categorias alterada');
    // Excluir uma categoria não é "reordenar" as outras.
    expect(categoryChangeSummary(antes, [antes[0], antes[2]])).toBe('categoria removida: Bebidas');
  });
});
