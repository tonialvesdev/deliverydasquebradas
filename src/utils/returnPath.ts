/**
 * Tela interna para onde voltar depois de entrar (o guard manda em "from"): só caminhos do próprio sistema, nunca
 * outro site nem as telas de acesso.
 */
export function returnPath(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== 'string' || !/^\/(?![/\\])/.test(from)) return null;
  return /^\/(login|cadastro|esqueci-senha|redefinir-senha)(?=$|[/?#])/.test(from) ? null : from;
}

/**
 * Volta para um dos outros apps depois de entrar (?voltar=/central ou ?voltar=/entregador): só esses dois endereços,
 * nunca outro site.
 */
export function voltarParaOutroApp(search: string): string | null {
  const voltar = new URLSearchParams(search).get('voltar') ?? '';
  return /^\/(central|entregador)(\/[A-Za-z0-9/_-]*)?$/.test(voltar) ? voltar : null;
}
