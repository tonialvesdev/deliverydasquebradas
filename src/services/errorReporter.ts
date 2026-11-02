/**
 * Envia para o servidor os erros que acontecem no navegador (painel, PDV e cardápio digital).
 * O administrador vê a lista em /admin. Cada erro igual é mandado uma vez por carregamento
 * da página, com um teto por página: um erro em laço não pode virar uma enxurrada de envios.
 */

const MAX_REPORTS_PER_PAGE = 10;
const sent = new Set<string>();

const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

/** Erros que não dizem respeito ao sistema: extensões do navegador, scripts de terceiros, rede caindo. */
export function isIgnorableError(message: string, stack = '') {
  return /ResizeObserver loop|^Script error\.?$|chrome-extension:|moz-extension:|Load failed|Failed to fetch|NetworkError/i.test(
    `${message}\n${stack}`
  );
}

export function reportClientError(error: unknown, extra?: { componentStack?: string }) {
  try {
    const value =
      error instanceof Error
        ? error
        : new Error(typeof error === 'string' ? error : (JSON.stringify(error) ?? String(error)));
    const message = value.message || value.name || 'Erro sem mensagem';
    const stack = [value.stack, extra?.componentStack].filter(Boolean).join('\n--- componentes ---\n');
    if (isIgnorableError(message, stack)) return;
    const key = `${message}|${(value.stack ?? '').split('\n')[1] ?? ''}`;
    if (sent.has(key) || sent.size >= MAX_REPORTS_PER_PAGE) return;
    sent.add(key);
    // Endereço sem a busca nem o fragmento: tokens de pedido e de redefinição de senha não saem daqui.
    const url = `${window.location.pathname.replace(/\/(status|redefinir-senha|entregador)\/[^/]+/, '/$1/…')}`;
    const source = window.maispedidoDesktop ? 'desktop' : 'client';
    void fetch('/api/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, message, stack: stack.slice(0, 4000), url, release: version }),
      keepalive: true
    }).catch(() => undefined);
  } catch {
    // Reportar erro nunca pode causar outro.
  }
}
