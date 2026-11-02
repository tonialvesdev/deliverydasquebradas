import { describe, expect, it } from 'vitest';
import type { MenuProduct } from '../types';
import { resolveSelection, startingPrice } from './productOptions';
import { applyPromotions, promotionActive, promotionSchedule, sanitizePromotion, type Promotion } from './promocoes';

// 2026-10-27 é terça. 21:00 UTC = 18:00 em São Paulo.
const terca18h = new Date('2026-10-27T21:00:00.000Z');
const produtos: MenuProduct[] = [
  {
    id: 'burger',
    businessId: 'b',
    name: 'X-Burguer',
    description: '',
    category: 'Lanches',
    price: 25,
    available: true
  },
  {
    id: 'pizza',
    businessId: 'b',
    name: 'Pizza',
    description: '',
    category: 'Pizzas',
    price: 0,
    available: true,
    optionGroups: [
      {
        id: 't',
        name: 'Tamanho',
        min: 1,
        max: 1,
        pricing: 'sum',
        options: [
          { id: 'p', name: 'Pequena', price: 40 },
          { id: 'g', name: 'Grande', price: 60 }
        ]
      }
    ]
  }
];
const promo = (parcial: Partial<Promotion>): Promotion => ({
  id: 'x',
  businessId: 'b',
  name: 'Promo',
  kind: 'percent',
  value: 20,
  productIds: ['burger', 'pizza'],
  days: [2],
  start: '18:00',
  end: '23:00',
  active: true,
  createdAt: '',
  updatedAt: '',
  ...parcial
});

describe('promoções programadas', () => {
  it('vale só no dia e horário escolhidos', () => {
    expect(promotionActive(promo({}), terca18h)).toBe(true);
    expect(promotionActive(promo({}), new Date('2026-10-27T20:59:00.000Z'))).toBe(false); // 17:59
    expect(promotionActive(promo({}), new Date('2026-10-28T02:00:00.000Z'))).toBe(false); // 23:00
    expect(promotionActive(promo({ days: [3] }), terca18h)).toBe(false);
    expect(promotionActive(promo({ active: false }), terca18h)).toBe(false);
    // Passa da meia-noite: terça 22:00 até 02:00 vale na madrugada de quarta.
    expect(promotionActive(promo({ start: '22:00', end: '02:00' }), new Date('2026-10-28T04:30:00.000Z'))).toBe(true);
    // Sábado 22:00 até 02:00 dá a volta na semana (domingo 01:00).
    expect(
      promotionActive(promo({ days: [6], start: '22:00', end: '02:00' }), new Date('2026-11-01T04:00:00.000Z'))
    ).toBe(true);
  });

  it('percentual vale sobre o item inteiro, com complementos', () => {
    const [burger, pizza] = applyPromotions(produtos, [promo({})], terca18h);
    expect(burger.discountPercent).toBe(20);
    expect(startingPrice(burger)).toBe(20);
    expect(burger.promotion).toEqual({ name: 'Promo', originalPrice: 25, until: '23:00' });
    expect(startingPrice(pizza)).toBe(32);
    expect(resolveSelection(pizza, [{ groupId: 't', optionIds: ['g'] }])).toMatchObject({ unitPrice: 48 });
  });

  it('preço promocional troca o preço base; vale o menor preço entre promoções', () => {
    const combo = promo({ id: 'combo', name: 'Combo do dia', kind: 'price', value: 19.9, productIds: ['burger'] });
    const [burger] = applyPromotions(produtos, [promo({ value: 10 }), combo], terca18h);
    expect(burger.price).toBe(19.9);
    expect(burger.discountPercent).toBeUndefined();
    expect(burger.promotion?.name).toBe('Combo do dia');
    expect(applyPromotions(produtos, [combo], new Date('2026-10-28T21:00:00.000Z'))[0]).toBe(produtos[0]);
  });

  it('valida a promoção vinda do painel', () => {
    const ok = sanitizePromotion(
      {
        name: ' Terça da pizza ',
        kind: 'percent',
        value: '15,5',
        productIds: ['pizza', 'nao-existe'],
        days: [2, 2, 9],
        start: '18:00',
        end: '23:00'
      },
      produtos
    );
    expect(ok).toEqual({
      value: {
        name: 'Terça da pizza',
        kind: 'percent',
        value: 15.5,
        productIds: ['pizza'],
        days: [2],
        start: '18:00',
        end: '23:00',
        active: true
      }
    });
    expect(
      sanitizePromotion(
        { name: 'X', kind: 'percent', value: 95, productIds: ['pizza'], days: [1], start: '10:00', end: '11:00' },
        produtos
      )
    ).toHaveProperty('error');
    expect(
      sanitizePromotion(
        { name: 'X', kind: 'price', value: 30, productIds: ['burger'], days: [1], start: '10:00', end: '11:00' },
        produtos
      )
    ).toHaveProperty('error');
    expect(
      sanitizePromotion(
        { name: 'X', kind: 'percent', value: 10, productIds: [], days: [1], start: '10:00', end: '11:00' },
        produtos
      )
    ).toHaveProperty('error');
    expect(
      sanitizePromotion(
        { name: 'X', kind: 'percent', value: 10, productIds: ['pizza'], days: [1], start: '10:00', end: '10:00' },
        produtos
      )
    ).toHaveProperty('error');
  });

  it('descreve os dias e o horário', () => {
    expect(promotionSchedule({ days: [2, 4], start: '18:00', end: '23:00' })).toBe('Ter e qui · 18:00 às 23:00');
    expect(promotionSchedule({ days: [0, 1, 2, 3, 4, 5, 6], start: '11:00', end: '15:00' })).toBe(
      'Todos os dias · 11:00 às 15:00'
    );
  });
});
