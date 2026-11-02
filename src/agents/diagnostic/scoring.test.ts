import { describe, expect, it } from 'vitest';
import { calculateDeliveryScore, findMainProblem, getScoreClassification } from './scoring';
import { getRecommendations } from './recommendations';
import type { Business } from '../../types';
const business = {
  id: 'b',
  userId: 'u',
  name: 'Teste',
  segment: 'Hamburgueria',
  city: '',
  state: '',
  description: '',
  averageTicket: 25,
  monthlyRevenue: 10000,
  monthlyOrders: 100,
  monthlyAdsInvestment: 0,
  mainSalesChannel: 'iFood',
  secondarySalesChannels: [],
  instagram: '',
  whatsapp: '',
  website: '',
  goal: '',
  createdAt: '',
  updatedAt: ''
} satisfies Business;
describe('Delivery Score', () => {
  it('calcula a média ponderada de modo determinístico', () =>
    expect(calculateDeliveryScore({ marketing: 70, ticket: 50, sales: 75, loyalty: 40, traffic: 65, offer: 80 })).toBe(
      63
    ));
  it('classifica faixas do score', () => {
    expect(getScoreClassification(39)).toBe('Crítico');
    expect(getScoreClassification(67)).toBe('Bom');
    expect(getScoreClassification(91)).toBe('Excelente');
  });
  it('encontra o menor indicador como gargalo', () =>
    expect(findMainProblem({ marketing: 78, ticket: 52, sales: 70, loyalty: 41, traffic: 65, offer: 82 })).toBe(
      'loyalty'
    ));
  it('gera ao menos três recomendações baseadas nas menores notas', () =>
    expect(
      getRecommendations(business, { marketing: 78, ticket: 52, sales: 70, loyalty: 41, traffic: 65, offer: 82 })
    ).toHaveLength(3));
});
