/**
 * Rolagem suave para uma seção da página, com deslocamento para o cabeçalho fixo.
 * Respeita `prefers-reduced-motion`: quem pediu menos movimento vai direto ao ponto.
 */
export function smoothScrollTo(id: string, offset = 24) {
  if (typeof document === 'undefined') return;
  const target = document.getElementById(id);
  if (!target) return;

  const prefersReducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({ top, behavior: prefersReducedMotion ? 'auto' : 'smooth' });

  if (typeof history !== 'undefined') history.replaceState(null, '', `#${id}`);
}
