import { describe, expect, it } from 'vitest';
import { productPhotoPrompt } from './fotoProduto';

describe('pedido de foto de produto da Lia', () => {
  it('leva nome, categoria e descrição, e proíbe texto, marca e pessoas', () => {
    const prompt = productPhotoPrompt({
      name: 'X-Bacon',
      category: 'Lanches',
      description: 'Pão brioche,\nhambúrguer 150 g e bacon crocante'
    });
    expect(prompt).toContain('"X-Bacon"');
    expect(prompt).toContain('Lanches');
    expect(prompt).toContain('Pão brioche, hambúrguer 150 g e bacon crocante');
    expect(prompt).toMatch(/No text.*no logos.*no people/);
  });

  it('sem descrição nem categoria, não deixa lacunas', () => {
    expect(productPhotoPrompt({ name: 'Açaí 500 ml' })).not.toMatch(/\(menu category|Dish details/);
  });
});
