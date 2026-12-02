import { describe, expect, it } from 'vitest';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import { filtrarItens, gruposDeComplementos, mudarOpcao, mudarSituacao, situacaoDoItem } from './cardapioVisao';

const grupo = (name: string, min: number, opcoes: [string, number, boolean?][]) => ({
  id: name,
  name,
  min,
  max: 2,
  pricing: 'sum' as const,
  options: opcoes.map(([nome, price, available]) => ({
    id: nome,
    name: nome,
    price,
    ...(available === false ? { available: false } : {})
  }))
});
const item = (id: string, extra: Partial<MenuCatalogProduct> = {}) =>
  ({ id, name: id, description: '', category: 'Lanches', price: 20, available: true, ...extra }) as MenuCatalogProduct;

describe('situação do item', () => {
  it('pausado some; esgotado aparece sem poder pedir; o resto está à venda', () => {
    expect(situacaoDoItem(item('a'))).toBe('venda');
    expect(situacaoDoItem(item('a', { soldOut: true }))).toBe('esgotado');
    expect(situacaoDoItem(item('a', { available: false, soldOut: true }))).toBe('pausado');
  });

  it('a ação em massa muda só os marcados', () => {
    const itens = [item('a'), item('b'), item('c', { available: false })];
    const esgotados = mudarSituacao(itens, new Set(['a', 'c']), 'esgotado');
    expect(esgotados.map(situacaoDoItem)).toEqual(['esgotado', 'venda', 'esgotado']);
    expect(mudarSituacao(esgotados, new Set(['a', 'c']), 'venda').map(situacaoDoItem)).toEqual([
      'venda',
      'venda',
      'venda'
    ]);
    expect(mudarSituacao(itens, new Set(['b']), 'pausado').map(situacaoDoItem)).toEqual([
      'venda',
      'pausado',
      'pausado'
    ]);
  });
});

describe('filtro dos itens', () => {
  const itens = [
    item('X-Bacon', { description: 'Pão, carne e bacon' }),
    item('Coca 2L', { category: 'Bebidas' }),
    item('Açaí 500', { category: 'Açaí', soldOut: true })
  ];

  it('por categoria, busca (sem acento) e situação', () => {
    expect(filtrarItens(itens, { categoria: 'Bebidas', busca: '', situacao: 'todos' }).map((i) => i.id)).toEqual([
      'Coca 2L'
    ]);
    expect(filtrarItens(itens, { categoria: null, busca: 'acai', situacao: 'todos' }).map((i) => i.id)).toEqual([
      'Açaí 500'
    ]);
    expect(filtrarItens(itens, { categoria: null, busca: 'bacon', situacao: 'todos' }).map((i) => i.id)).toEqual([
      'X-Bacon'
    ]);
    expect(filtrarItens(itens, { categoria: null, busca: '', situacao: 'esgotado' }).map((i) => i.id)).toEqual([
      'Açaí 500'
    ]);
  });
});

describe('grupos de complementos', () => {
  const itens = [
    item('X-Bacon', {
      optionGroups: [
        grupo('Adicionais', 0, [
          ['Cheddar', 3],
          ['Ovo', 2]
        ])
      ]
    }),
    item('X-Tudo', {
      optionGroups: [
        grupo('adicionais', 0, [
          ['Cheddar', 3, false],
          ['Bacon', 4]
        ])
      ]
    }),
    item('Combo', { optionGroups: [grupo('Bebida', 1, [['Coca', 0]])] }),
    item('Pizza', { pizza: { sizes: [] } as never, optionGroups: [grupo('Borda', 0, [['Catupiry', 8]])] })
  ];

  it('junta os grupos de mesmo nome e conta os itens que usam; pizza fica de fora', () => {
    const grupos = gruposDeComplementos(itens);
    expect(grupos.map((g) => [g.nome, g.itens.length, g.obrigatorio])).toEqual([
      ['Adicionais', 2, false],
      ['Bebida', 1, true]
    ]);
    expect(grupos[0].opcoes.map((o) => o.nome)).toEqual(['Cheddar', 'Ovo', 'Bacon']);
  });

  it('opção só fica indisponível se estiver desligada em todos os itens', () => {
    const [adicionais] = gruposDeComplementos(itens);
    expect(adicionais.opcoes.find((o) => o.nome === 'Cheddar')?.disponivel).toBe(true);
  });

  it('desligar uma opção vale para todos os itens do grupo, e ligar de novo também', () => {
    const desligado = mudarOpcao(itens, 'adicionais', 'cheddar', false);
    expect(gruposDeComplementos(desligado)[0].opcoes.find((o) => o.nome === 'Cheddar')?.disponivel).toBe(false);
    // O outro grupo e a pizza não mudam.
    expect(desligado[2]).toBe(itens[2]);
    expect(desligado[3]).toBe(itens[3]);
    const ligado = mudarOpcao(desligado, 'adicionais', 'Cheddar', true);
    expect(ligado[0].optionGroups![0].options[0]).not.toHaveProperty('available');
  });
});
