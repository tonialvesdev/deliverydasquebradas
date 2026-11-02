import type { Business, Customer, Product, ScoreCategories, ScoreCategory } from '../../types';
import { SCORING } from './config';

const byRange = (value: number, ranges: readonly { max: number; score: number }[]) =>
  ranges.find((range) => value <= range.max)?.score ?? 0;
const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export function calculateCategories(
  business: Business,
  products: Product[] = [],
  customers: Customer[] = []
): ScoreCategories {
  const ticket = byRange(business.averageTicket, SCORING.ticket);
  const sales = byRange(business.monthlyOrders, SCORING.orders);
  const adRatio = business.monthlyRevenue ? business.monthlyAdsInvestment / business.monthlyRevenue : 0;
  const traffic =
    adRatio === 0 ? 45 : adRatio < SCORING.adRatio.low ? 60 : adRatio <= SCORING.adRatio.healthy ? 85 : 65;
  const channels = [business.mainSalesChannel, ...business.secondarySalesChannels].filter(Boolean).length;
  const marketing = clamp(
    45 + channels * 15 + (business.instagram ? 10 : 0) + (business.monthlyAdsInvestment ? 10 : 0)
  );
  const activeProducts = products.filter((product) => product.active);
  const offer = activeProducts.length
    ? clamp(
        45 +
          Math.min(activeProducts.length, 6) * 6 +
          (activeProducts.some((p) => p.category.toLowerCase().includes('combo')) ? 20 : 0)
      )
    : 55;
  const repeatRate = customers.length
    ? customers.filter((customer) => customer.totalOrders >= 2).length / customers.length
    : 0;
  const loyalty = customers.length ? clamp(35 + repeatRate * 65) : 50;
  return { marketing, ticket, sales, loyalty, traffic, offer };
}

export function calculateDeliveryScore(categories: ScoreCategories) {
  return clamp(
    (Object.keys(SCORING.weights) as ScoreCategory[]).reduce(
      (total, key) => total + categories[key] * SCORING.weights[key],
      0
    )
  );
}

export function getScoreClassification(score: number) {
  if (score < 40) return 'Crítico';
  if (score < 60) return 'Precisa melhorar';
  if (score < 75) return 'Bom';
  if (score < 90) return 'Muito bom';
  return 'Excelente';
}

export function findMainProblem(categories: ScoreCategories): ScoreCategory {
  return (Object.entries(categories) as [ScoreCategory, number][]).sort((a, b) => a[1] - b[1])[0][0];
}
