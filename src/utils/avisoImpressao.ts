/**
 * Aviso rápido no canto superior direito ("Comanda #12 impressa"): aparece por 2,5 s e some sozinho.
 * Feito direto no DOM para poder ser chamado de qualquer lugar (botão Imprimir, reimpressão).
 */
export function showPrintToast(text: string, tone: 'ok' | 'error' = 'ok') {
  if (typeof document === 'undefined') return;
  document.querySelector('.print-toast')?.remove();
  const toast = document.createElement('div');
  toast.className = `print-toast is-${tone}`;
  toast.setAttribute('role', 'status');
  toast.textContent = text;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.classList.add('is-leaving'), 2_500);
  window.setTimeout(() => toast.remove(), 2_900);
}
