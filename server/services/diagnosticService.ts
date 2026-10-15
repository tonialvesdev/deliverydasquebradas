import { randomUUID } from 'node:crypto';
import { calculateCategories, calculateDeliveryScore, findMainProblem } from '../../src/agents/diagnostic/scoring';
import { getRecommendations } from '../../src/agents/diagnostic/recommendations';
import { analyzeOrders } from '../../src/agents/diagnostic/orders';
import { checkBusinessCoherence } from '../../src/agents/diagnostic/coherence';
import type { Business, Customer, Diagnostic, Order, Product } from '../../src/types';
import { mutateCollection, readCollection } from '../database/jsonRepository';
import { buildDiagnosticContext } from './llm/context';
import { buildDiagnosticPrompt } from './llm/prompt';
import { requestLlmInsight } from './llm/client';

export async function runDiagnostic(business: Business): Promise<Diagnostic> {
  const products = (await readCollection<Product>('products')).filter((item) => item.businessId === business.id);
  const customers = (await readCollection<Customer>('customers')).filter((item) => item.businessId === business.id);
  const orders = (await readCollection<Order>('orders')).filter((item) => item.businessId === business.id);

  const categories = calculateCategories(business, products, customers);
  // Padrões dos pedidos reais: dia forte, dia fraco, horário de pico e canais.
  const ordersInsights = analyzeOrders(orders, customers);
  // Dados que não batem entre si entram como aviso no diagnóstico.
  const issues = checkBusinessCoherence(business, products, customers, orders);

  const context = buildDiagnosticContext(business, products, customers);
  const insight = await requestLlmInsight(buildDiagnosticPrompt(context));
  if (insight) console.info('[maispedido] insight do LLM ignorado nesta versão:', insight.slice(0, 80));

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
