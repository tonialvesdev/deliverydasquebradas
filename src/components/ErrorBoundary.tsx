import React from 'react';
import { reportClientError } from '../services/errorReporter';

type Props = { children: React.ReactNode };
type State = { error: Error | null; details: string };

/** Primeiras linhas da pilha de componentes, para o bloco de detalhes técnicos. */
export function extractComponentStack(componentStack: string | undefined | null): string {
  return String(componentStack || '')
    .split('\n')
    .slice(1, 4)
    .join('\n')
    .trim();
}

/**
 * Última linha de defesa contra erro de renderização.
 * Sem isso, uma exceção em qualquer componente derruba a árvore inteira e o
 * usuário fica com a tela branca, sem mensagem e sem saída.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, details: '' };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Registro para diagnóstico: no console para quem estiver depurando e no servidor para o administrador.
    console.error('[maispedido] erro de renderização:', error, info.componentStack);
    reportClientError(error, { componentStack: info.componentStack ?? undefined });
    this.setState({ details: extractComponentStack(info.componentStack) });
  }

  componentDidMount() {
    // Erros fora do ciclo de render (evento, timer, promise) não passam pelo React:
    // aqui eles viram console e registro no servidor, sem derrubar a interface que já está na tela.
    window.addEventListener('error', this.handleWindowError);
    window.addEventListener('unhandledrejection', this.handleRejection);
  }

  componentWillUnmount() {
    window.removeEventListener('error', this.handleWindowError);
    window.removeEventListener('unhandledrejection', this.handleRejection);
  }

  handleWindowError = (event: ErrorEvent) => {
    console.error('[maispedido] erro não tratado:', event.error ?? event.message);
    reportClientError(event.error ?? event.message);
  };

  handleRejection = (event: PromiseRejectionEvent) => {
    console.error('[maispedido] promessa rejeitada sem tratamento:', event.reason);
    // Erro de API (ApiError) já virou mensagem na tela e, se for do servidor, já foi registrado lá.
    if ((event.reason as { name?: string } | null)?.name !== 'ApiError') reportClientError(event.reason);
  };

  render() {
    const { error, details } = this.state;
    if (!error) return this.props.children;

    return (
      <main className="loader">
        <div className="loader-box">
          <p className="eyebrow">ALGO DEU ERRADO</p>
          <h1>Encontramos um problema inesperado</h1>
          <p>
            A tela não conseguiu ser montada, mas seus dados estão salvos. Recarregue para continuar de onde parou.
          </p>
          <div className="loader-actions">
            <button type="button" className="button" onClick={() => window.location.reload()}>
              Recarregar o sistema
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                window.location.href = '/';
              }}
            >
              Voltar ao início
            </button>
          </div>
          <details className="error-details">
            <summary>Detalhes técnicos</summary>
            <p className="error">{error.message}</p>
            {details && <pre>{details}</pre>}
          </details>
        </div>
      </main>
    );
  }
}
