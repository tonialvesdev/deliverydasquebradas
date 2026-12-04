import type { StorefrontOrder } from '../../src/types';

export type ReviewSummary = {
  count: number;
  /** Média de 1 a 5 com uma casa, ou null sem avaliações. */
  average: number | null;
  /** Quantidade de avaliações com 1, 2, 3, 4 e 5 estrelas (nesta ordem). */
  distribution: [number, number, number, number, number];
  recent: { orderNumber: number; customerName: string; rating: number; comment?: string; createdAt: string }[];
};

/** Resumo das avaliações feitas a partir de `since`, com as mais recentes primeiro. */
export function summarizeReviews(orders: StorefrontOrder[], since: Date, recentLimit = 50): ReviewSummary {
  const reviewed = orders
    .filter((order) => order.review && new Date(order.review.createdAt) >= since)
    .sort((a, b) => b.review!.createdAt.localeCompare(a.review!.createdAt));
  const distribution: ReviewSummary['distribution'] = [0, 0, 0, 0, 0];
  reviewed.forEach((order) => {
    distribution[order.review!.rating - 1] += 1;
  });
  const total = reviewed.reduce((sum, order) => sum + order.review!.rating, 0);
  return {
    count: reviewed.length,
    average: reviewed.length ? Math.round((total / reviewed.length) * 10) / 10 : null,
    distribution,
    recent: reviewed.slice(0, recentLimit).map((order) => ({
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      rating: order.review!.rating,
      comment: order.review!.comment,
      createdAt: order.review!.createdAt
    }))
  };
}

/** Avaliação enviada pelo cliente: nota inteira de 1 a 5 e comentário opcional (até 500 caracteres). */
export function parseReview(
  body: unknown
): { rating: number; comment?: string; entregador?: number } | { error: string } {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const rating = input.rating;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5)
    return { error: 'Escolha de 1 a 5 estrelas.' };
  const comment = typeof input.comment === 'string' ? input.comment.trim().slice(0, 500) : '';
  // Nota do entregador da rede: opcional, de 1 a 5.
  const entregador =
    typeof input.entregador === 'number' &&
    Number.isInteger(input.entregador) &&
    input.entregador >= 1 &&
    input.entregador <= 5
      ? input.entregador
      : undefined;
  return { rating, comment: comment || undefined, ...(entregador ? { entregador } : {}) };
}
