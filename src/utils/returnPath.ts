/**
 * Tela interna para onde voltar depois de entrar (o guard manda em "from"): só caminhos do próprio sistema, nunca
 * outro site nem as telas de acesso.
 */
export function returnPath(state: unknown): string | null {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== 'string' || !/^\/(?![/\\])/.test(from)) return null;
  return /^\/(login|cadastro|esqueci-senha|redefinir-senha)(?=$|[/?#])/.test(from) ? null : from;
}
