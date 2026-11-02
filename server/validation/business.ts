const textFields = [
  'name',
  'segment',
  'city',
  'state',
  'description',
  'mainSalesChannel',
  'instagram',
  'whatsapp',
  'website',
  'goal'
] as const;
const numberFields = ['averageTicket', 'monthlyRevenue', 'monthlyOrders', 'monthlyAdsInvestment'] as const;
export type BusinessUpdate = Record<string, string | number | string[]>;

export function validateBusinessUpdate(input: unknown): { value?: BusinessUpdate; message?: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return { message: 'Dados do estabelecimento inválidos.' };
  const body = input as Record<string, unknown>;
  const result: BusinessUpdate = {};
  for (const key of textFields)
    if (key in body) {
      if (typeof body[key] !== 'string' || body[key].trim().length > 160) return { message: `Campo ${key} inválido.` };
      result[key] = body[key].trim();
    }
  for (const key of numberFields)
    if (key in body) {
      const value = body[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
        return { message: `Campo ${key} deve ser um número positivo.` };
      result[key] = value;
    }
  if ('secondarySalesChannels' in body) {
    if (
      !Array.isArray(body.secondarySalesChannels) ||
      body.secondarySalesChannels.some((item) => typeof item !== 'string')
    )
      return { message: 'Canais secundários inválidos.' };
    result.secondarySalesChannels = body.secondarySalesChannels.slice(0, 5);
  }
  return { value: result };
}
