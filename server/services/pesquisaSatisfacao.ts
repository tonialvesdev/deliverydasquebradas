import type { Business, User } from '../../src/types';

/**
 * Pesquisa de satisfação dos lojistas (NPS): "De 0 a 10, quanto você indicaria o Delivery das Quebradas?" e um comentário.
 * Aparece no painel depois de 30 dias de conta e, respondida, só volta 90 dias depois. O admin vê o NPS
 * (% de quem dá 9 ou 10 menos % de quem dá 0 a 6) e os comentários: avisa quem está para cancelar.
 */

export const NPS_RESPONSES = 'nps-responses';

export interface NpsResponse {
  id: string;
  userId: string;
  businessId: string;
  businessName: string;
  score: number;
  comment?: string;
  createdAt: string;
}

export function parseNps(raw: unknown, newId: () => string, user: User, business: Business, now = new Date()) {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const score = Number(input.score);
  if (!Number.isInteger(score) || score < 0 || score > 10) return null;
  const comment = typeof input.comment === 'string' ? input.comment.trim().slice(0, 600) : '';
  return {
    id: newId(),
    userId: user.id,
    businessId: business.id,
    businessName: business.name,
    score,
    ...(comment ? { comment } : {}),
    createdAt: now.toISOString()
  } satisfies NpsResponse;
}

/** NPS das respostas dos últimos 180 dias (a mais recente de cada loja) e os comentários. */
export function npsSummary(responses: NpsResponse[], now = new Date()) {
  const recent = responses.filter((item) => now.getTime() - Date.parse(item.createdAt) < 180 * 86_400_000);
  const latest = new Map<string, NpsResponse>();
  for (const item of recent)
    if (!latest.has(item.businessId) || latest.get(item.businessId)!.createdAt < item.createdAt)
      latest.set(item.businessId, item);
  const list = [...latest.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const promoters = list.filter((item) => item.score >= 9).length;
  const detractors = list.filter((item) => item.score <= 6).length;
  return {
    answers: list.length,
    promoters,
    passives: list.length - promoters - detractors,
    detractors,
    nps: list.length ? Math.round(((promoters - detractors) / list.length) * 100) : null,
    responses: list.slice(0, 50)
  };
}
