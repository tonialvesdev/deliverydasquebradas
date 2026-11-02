import { randomUUID } from 'node:crypto';
import { calculateCategories, calculateDeliveryScore, findMainProblem } from '../../src/agents/diagnostic/scoring';
import { getRecommendations } from '../../src/agents/diagnostic/recommendations';
import { analyzeOrders } from '../../src/agents/diagnostic/orders';
import { checkBusinessCoherence } from '../../src/agents/diagnostic/coherence';
import type { Business, Customer, Diagnostic, MenuProduct, Order, Product } from '../../src/types';
import { mutateCollection, readCollectionBy } from '../database/repository';

/**
 * Produtos para o diagnóstico. A coleção 'products' (com custo e volume) só existe em
 * dados importados; o cardápio real fica em 'menu-products'. Sem a primeira, o
 * diagnóstico usa o cardápio, para não dizer "nenhum produto" a quem tem cardápio cheio.
 */
async function productsFor(businessId: string): Promise<Product[]> {
  const detailed = await readCollectionBy<Product>('products', 'businessId', businessId);
  if (detailed.length) return detailed;
  return (await readCollectionBy<MenuProduct>('menu-products', 'businessId', businessId)).map((item) => ({
    id: item.id,
    businessId,
    name: item.name,
    category: item.category,
    price: item.price,
    cost: 0,
    active: item.available,
    salesVolume: 0,
    createdAt: ''
  }));
}

export async function runDiagnostic(business: Business): Promise<Diagnostic> {
  const products = await productsFor(business.id);
  const customers = await readCollectionBy<Customer>('customers', 'businessId', business.id);
  const orders = await readCollectionBy<Order>('orders', 'businessId', business.id);

  const categories = calculateCategories(business, products, customers);
  // Padrões dos pedidos reais: dia forte, dia fraco, horário de pico e canais.
  const ordersInsights = analyzeOrders(orders, customers);
  // Dados que não batem entre si entram como aviso no diagnóstico.
  const issues = checkBusinessCoherence(business, products, customers, orders);

  const diagnostic: Diagnostic = {
    id: randomUUID(),
    businessId: business.id,
    score: calculateDeliveryScore(categories),
    categories,
    mainProblem: findMainProblem(categories),
    secondaryProblems: Object.entries(categories)
      .sort((a, b) => a[1] - b[1])
      .slice(1, 3)
      .map(([key]) => key) as Diagnostic['secondaryProblems'],
    recommendations: getRecommendations(business, categories, { orders: ordersInsights, issues }),
    issues,
    orders: ordersInsights,
    createdAt: new Date().toISOString()
  };

  // Substitui o diagnóstico anterior deste negócio dentro da mesma seção crítica,
  // para que dois recálculos simultâneos não percam o registro um do outro.
  await mutateCollection<Diagnostic, undefined>('diagnostics', (all) => ({
    items: [diagnostic, ...all.filter((item) => item.businessId !== business.id)],
    result: undefined
  }));

  return diagnostic;
}
