import type { MenuProduct, StorefrontOrder } from '../types';
import { cmvReport, productCosts, type Ingredient, type Recipe } from './estoque';

/**
 * Engenharia de cardápio (matriz de Kasavana e Smith): cada prato com ficha técnica é colocado num quadrante pelo
 * quanto vende (popularidade) e pelo quanto deixa por unidade (margem de contribuição = preço vendido − custo dos
 * insumos). As linhas de corte são as clássicas: popular é quem vende pelo menos 70% da média de unidades por
 * prato; margem alta é quem deixa pelo menos a margem média ponderada pelas vendas.
 */

export type MenuClass = 'estrela' | 'burro-de-carga' | 'quebra-cabeca' | 'abacaxi';

export const MENU_CLASSES: Record<MenuClass, { label: string; meaning: string; action: string }> = {
  estrela: {
    label: 'Estrela',
    meaning: 'Vende muito e deixa boa margem.',
    action: 'Mantenha em destaque e não mexa na receita nem no preço sem motivo.'
  },
  'burro-de-carga': {
    label: 'Burro de carga',
    meaning: 'Vende muito, mas deixa pouca margem.',
    action: 'Suba o preço aos poucos, reveja o custo da receita ou monte combo com um item de margem alta.'
  },
  'quebra-cabeca': {
    label: 'Quebra-cabeça',
    meaning: 'Deixa boa margem, mas vende pouco.',
    action: 'Dê visibilidade: foto melhor, topo da categoria, sugestão no atendimento e um Reel da Lia.'
  },
  abacaxi: {
    label: 'Abacaxi',
    meaning: 'Vende pouco e deixa pouca margem.',
    action: 'Reformule (receita, porção ou preço) ou tire do cardápio para simplificar a cozinha.'
  }
};

export type MenuEngineeringRow = {
  productId: string;
  name: string;
  category: string;
  quantity: number;
  /** Margem de contribuição por unidade (média do que foi vendido; sem venda, pelo preço do cardápio). */
  unitMargin: number;
  totalMargin: number;
  /** Parte das unidades vendidas no período (0 a 100). */
  mixPercent: number;
  className: MenuClass;
};

export type MenuEngineering = {
  from: string;
  to: string;
  rows: MenuEngineeringRow[];
  popularityCut: number;
  marginCut: number;
  /** Pratos vendidos no período sem ficha técnica: ficam fora da matriz (sem custo, não há margem). */
  withoutRecipe: { name: string; quantity: number }[];
};

const round = (value: number) => Math.round(value * 100) / 100;

export function menuEngineering(
  products: MenuProduct[],
  orders: StorefrontOrder[],
  recipes: Recipe[],
  ingredients: Ingredient[],
  from: string,
  to: string
): MenuEngineering {
  const report = cmvReport(orders, recipes, ingredients, from, to);
  const sold = new Map(report.products.map((row) => [row.productId, row]));
  const costs = productCosts(products, recipes, ingredients).filter((cost) => cost.hasRecipe);
  const base = costs.map((cost) => {
    const row = sold.get(cost.productId);
    const quantity = row?.quantity ?? 0;
    const unitMargin = quantity ? round((row!.revenue - row!.cmv) / quantity) : round(cost.margin);
    return { productId: cost.productId, name: cost.name, category: cost.category, quantity, unitMargin };
  });
  const totalQuantity = base.reduce((sum, row) => sum + row.quantity, 0);
  const popularityCut = base.length ? round((totalQuantity / base.length) * 0.7) : 0;
  const marginCut = totalQuantity
    ? round(base.reduce((sum, row) => sum + row.unitMargin * row.quantity, 0) / totalQuantity)
    : base.length
      ? round(base.reduce((sum, row) => sum + row.unitMargin, 0) / base.length)
      : 0;
  const rows = base
    .map((row): MenuEngineeringRow => {
      const popular = totalQuantity > 0 && row.quantity >= popularityCut;
      const profitable = row.unitMargin >= marginCut;
      return {
        ...row,
        totalMargin: round(row.unitMargin * row.quantity),
        mixPercent: totalQuantity ? Math.round((row.quantity / totalQuantity) * 1000) / 10 : 0,
        className: popular ? (profitable ? 'estrela' : 'burro-de-carga') : profitable ? 'quebra-cabeca' : 'abacaxi'
      };
    })
    .sort((a, b) => b.totalMargin - a.totalMargin || b.quantity - a.quantity);
  return {
    from,
    to,
    rows,
    popularityCut,
    marginCut,
    withoutRecipe: report.withoutRecipe.map((item) => ({ name: item.name, quantity: item.quantity }))
  };
}
