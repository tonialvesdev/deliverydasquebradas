export const SCORING = {
  ticket: [
    { max: 29.99, score: 35 },
    { max: 39.99, score: 55 },
    { max: 59.99, score: 75 },
    { max: Infinity, score: 92 }
  ],
  orders: [
    { max: 199, score: 35 },
    { max: 499, score: 55 },
    { max: 999, score: 75 },
    { max: Infinity, score: 90 }
  ],
  adRatio: { low: 0.02, healthy: 0.1 },
  weights: { marketing: 0.16, ticket: 0.2, sales: 0.2, loyalty: 0.16, traffic: 0.14, offer: 0.14 }
} as const;

export const CATEGORY_LABELS = {
  marketing: 'Marketing',
  ticket: 'Ticket médio',
  sales: 'Vendas',
  loyalty: 'Fidelização',
  traffic: 'Tráfego',
  offer: 'Oferta'
} as const;
