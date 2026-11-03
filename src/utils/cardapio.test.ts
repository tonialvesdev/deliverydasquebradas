import { describe, expect, it } from 'vitest';
import type { MenuCategory, MenuProduct } from '../types';
import {
  adjustPrice,
  completeCategories,
  menuFor,
  menuQuality,
  orderBlock,
  sanitizeCategories,
  sanitizeSchedule,
  scheduleOpen,
  scheduleText
} from './cardapio';

const sexta2330 = new Date('2026-11-06T23:30:00-03:00');
const sabado0130 = new Date('2026-11-07T01:30:00-03:00');
const domingoMeioDia = new Date('2026-11-08T12:00:00-03:00');

let next = 0;
const makeId = () => `id-${++next}`;

const product = (id: string, category: string, extra: Partial<MenuProduct> = {}): MenuProduct => ({
  id,
  businessId: 'b1',
  name: id,
  description: '',
  category,
  price: 10,
  available: true,
  ...extra
});

describe('horário de itens e categorias', () => {
  it('limpa o horário: dias válidos sem repetir e horas HH:MM', () => {
    expect(sanitizeSchedule({ days: [5, 5, 1, 9, -1, 2.5], start: '18:00', end: '23:00' })).toEqual({
      days: [1, 5],
      start: '18:00',
      end: '23:00'
    });
    expect(sanitizeSchedule({ days: [], start: '18:00', end: '23:00' })).toBeUndefined();
    expect(sanitizeSchedule({ days: [1], start: '25:00', end: '23:00' })).toBeUndefined();
    expect(sanitizeSchedule({ days: [1], start: '10:00', end: '10:00' })).toBeUndefined();
  });

  it('horário que passa da meia-noite vale até a madrugada do dia seguinte', () => {
    const sextaNoite = { days: [5], start: '18:00', end: '02:00' };
    expect(scheduleOpen(sextaNoite, sexta2330)).toBe(true);
    expect(scheduleOpen(sextaNoite, sabado0130)).toBe(true);
    expect(scheduleOpen(sextaNoite, domingoMeioDia)).toBe(false);
    expect(scheduleOpen(undefined, domingoMeioDia)).toBe(true);
  });

  it('descreve o horário para a loja', () => {
    expect(scheduleText({ days: [1, 2, 3, 4, 5], start: '11:00', end: '15:00' })).toBe('Seg a Sex · 11:00–15:00');
    expect(scheduleText({ days: [0, 6], start: '18:00', end: '23:00' })).toBe('Sáb e Dom · 18:00–23:00');
    expect(scheduleText({ days: [1, 3], start: '18:00', end: '23:00' })).toBe('Seg e Qua · 18:00–23:00');
    expect(scheduleText({ days: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '12:00' })).toBe(
      'Todos os dias · 08:00–12:00'
    );
  });
});

describe('categorias', () => {
  it('limpa as categorias: sem nome vazio nem repetido, canais só quando algum está desligado', () => {
    const list = sanitizeCategories(
      [
        { id: 'a', name: ' Pizzas ', paused: true },
        { name: 'pizzas' },
        { name: '' },
        { id: 'c', name: 'Bebidas', channels: { storefront: true, pdv: true } },
        { id: 'd', name: 'Balcão', channels: { storefront: false } }
      ],
      'b1',
      makeId
    );
    expect(list).toEqual([
      { id: 'a', businessId: 'b1', name: 'Pizzas', paused: true },
      { id: 'c', businessId: 'b1', name: 'Bebidas' },
      { id: 'd', businessId: 'b1', name: 'Balcão', channels: { storefront: false, pdv: true } }
    ]);
  });

  it('completa com as categorias que só existem nos produtos, no fim e na ordem dos produtos', () => {
    const saved: MenuCategory[] = [{ id: 'x', businessId: 'b1', name: 'Bebidas' }];
    const list = completeCategories(
      saved,
      [{ category: 'Pizzas' }, { category: 'bebidas' }, { category: 'Doces' }],
      'b1',
      makeId
    );
    expect(list.map((category) => category.name)).toEqual(['Bebidas', 'Pizzas', 'Doces']);
  });
});

describe('o que cada canal mostra', () => {
  const categories: MenuCategory[] = [
    { id: '1', businessId: 'b1', name: 'Bebidas' },
    { id: '2', businessId: 'b1', name: 'Pizzas' },
    { id: '3', businessId: 'b1', name: 'Almoço', schedule: { days: [1, 2, 3, 4, 5], start: '11:00', end: '15:00' } },
    { id: '4', businessId: 'b1', name: 'Sobremesas', paused: true },
    { id: '5', businessId: 'b1', name: 'Balcão', channels: { storefront: false, pdv: true } }
  ];
  const products = [
    product('pizza', 'Pizzas'),
    product('suco', 'Bebidas'),
    product('pf', 'Almoço'),
    product('pudim', 'Sobremesas'),
    product('bala', 'Balcão'),
    product('coca', 'Bebidas', { soldOut: true }),
    product('agua', 'Bebidas', { available: false }),
    product('rodizio', 'Pizzas', { schedule: { days: [5], start: '18:00', end: '23:59' } })
  ];

  it('esconde o pausado, o fora do horário e o canal desligado; o esgotado continua, na ordem das categorias', () => {
    expect(menuFor(products, categories, 'storefront', domingoMeioDia).map((item) => item.id)).toEqual([
      'suco',
      'coca',
      'pizza'
    ]);
    expect(menuFor(products, categories, 'pdv', sexta2330).map((item) => item.id)).toEqual([
      'suco',
      'coca',
      'pizza',
      'rodizio',
      'bala'
    ]);
  });

  it('diz por que um item não pode ser pedido', () => {
    expect(orderBlock(products[1], categories, 'storefront', domingoMeioDia)).toBeNull();
    expect(orderBlock(products[5], categories, 'storefront', domingoMeioDia)).toBe('esgotou');
    expect(orderBlock(products[3], categories, 'storefront', domingoMeioDia)).toBe('não está disponível agora');
    expect(orderBlock(undefined, categories, 'storefront', domingoMeioDia)).toBe('não está disponível agora');
  });
});

describe('qualidade e edição em massa', () => {
  it('mede foto e descrição do cardápio', () => {
    expect(
      menuQuality([
        { image: 'data:x', description: 'Molho, mussarela e manjericão' },
        { image: undefined, description: 'Curta' },
        { image: 'data:y', description: '' },
        { image: undefined, description: 'Calabresa fatiada e cebola' }
      ])
    ).toEqual({ total: 4, photoPercent: 50, descriptionPercent: 50, score: 50 });
    expect(menuQuality([])).toMatchObject({ score: 0 });
  });

  it('reajusta preço em porcentagem ou valor, sem ficar negativo', () => {
    expect(adjustPrice(40, 'percent', 10)).toBe(44);
    expect(adjustPrice(39.9, 'percent', -5)).toBe(37.91);
    expect(adjustPrice(10, 'amount', 2.5)).toBe(12.5);
    expect(adjustPrice(3, 'amount', -5)).toBe(0);
  });
});
