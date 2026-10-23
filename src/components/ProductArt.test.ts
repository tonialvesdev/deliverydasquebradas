import { describe, expect, it } from 'vitest';
import { productArtKind } from './ProductArt';

describe('ilustração do produto sem foto', () => {
  it('escolhe pela categoria', () => {
    expect(productArtKind('Pizzas tradicionais')).toBe('pizza');
    expect(productArtKind('Hambúrgueres')).toBe('burger');
    expect(productArtKind('Bebidas')).toBe('drink');
    expect(productArtKind('Sobremesas')).toBe('dessert');
    expect(productArtKind('Combos')).toBe('combo');
    expect(productArtKind('Pratos executivos')).toBe('meal');
  });

  it('usa o nome quando a categoria não diz nada', () => {
    expect(productArtKind('Destaques', 'Suco natural')).toBe('drink');
    expect(productArtKind('Mais pedidos', 'X-Salada')).toBe('burger');
    expect(productArtKind('Promoções da casa', 'Açaí 500 ml')).toBe('combo');
  });

  it('cai num prato genérico quando não reconhece', () => {
    expect(productArtKind('Diversos', 'Item da casa')).toBe('dish');
  });
});
