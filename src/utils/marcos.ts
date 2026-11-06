/** Marcos de pedidos que a loja comemora. Sempre um número que ela já alcançou, nunca arredondado para cima. */
export const ORDER_MILESTONES = [100, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000];

/** Maior marco já alcançado, ou null se ainda não chegou ao primeiro. */
export function reachedMilestone(orders: number) {
  return ORDER_MILESTONES.filter((milestone) => orders >= milestone).at(-1) ?? null;
}
