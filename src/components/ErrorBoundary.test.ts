import { describe, expect, it } from 'vitest';
import React from 'react';
import { ErrorBoundary, extractComponentStack } from './ErrorBoundary';

class Exploding extends React.Component {
  render(): React.ReactNode {
    throw new Error('falha proposital no componente');
  }
}

/** Renderiza a árvore em texto simples, sem DOM, para inspecionar o resultado. */
function renderToText(node: React.ReactNode): string {
  const walk = (current: React.ReactNode): string => {
    if (current === null || current === undefined || typeof current === 'boolean') return '';
    if (typeof current === 'string' || typeof current === 'number') return String(current);
    if (Array.isArray(current)) return current.map(walk).join(' ');
    const element = current as React.ReactElement<{ children?: React.ReactNode }>;
    return walk(element.props?.children);
  };
  return walk(node);
}

/** Captura e silencia o console durante o teste. */
function withSilencedConsole<T>(run: () => T): { result: T; logged: string[] } {
  const logged: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(' '));
  };
  try {
    return { result: run(), logged };
  } finally {
    console.error = originalError;
  }
}

describe('ErrorBoundary', () => {
  it('renderiza os filhos quando não há erro', () => {
    const boundary = new ErrorBoundary({ children: React.createElement('p', null, 'conteúdo normal') });
    expect(renderToText(boundary.render())).toContain('conteúdo normal');
  });

  it('captura o erro e troca a árvore pela tela de recuperação', () => {
    const boundary = new ErrorBoundary({ children: React.createElement(Exploding) });
    const erro = new Error('falha proposital no componente');
    const info = { componentStack: '\n    em Exploding\n    em App' } as unknown as React.ErrorInfo;

    // O React chama getDerivedStateFromError antes de renderizar de novo.
    boundary.state = { ...boundary.state, ...ErrorBoundary.getDerivedStateFromError(erro) };

    const { logged } = withSilencedConsole(() => boundary.componentDidCatch(erro, info));
    expect(logged.join(' ')).toContain('erro de renderização');

    const texto = renderToText(boundary.render());
    expect(texto).toContain('Encontramos um problema inesperado');
    expect(texto).toContain('Recarregar o sistema');
    expect(texto).toContain('Voltar ao início');
    expect(texto).toContain('Detalhes técnicos');
    expect(texto).toContain('falha proposital no componente');
    expect(texto).toContain('seus dados estão salvos');
  });

  it('extrai as primeiras linhas da pilha de componentes para o diagnóstico', () => {
    const pilha = ['', '    em Exploding', '    em Formulario', '    em App', '    em Root', '    em Extra'].join('\n');

    const detalhes = extractComponentStack(pilha);
    expect(detalhes).toContain('Exploding');
    expect(detalhes).toContain('App');
    expect(detalhes).not.toContain('Extra');
    expect(extractComponentStack(undefined)).toBe('');
    expect(extractComponentStack('')).toBe('');
  });

  it('registra erro de evento e promessa rejeitada sem derrubar a interface', () => {
    const boundary = new ErrorBoundary({ children: null });
    const { logged } = withSilencedConsole(() => {
      boundary.handleWindowError({
        error: new Error('quebrou num clique'),
        message: 'quebrou num clique'
      } as ErrorEvent);
      boundary.handleRejection({ reason: new Error('promessa solta') } as PromiseRejectionEvent);
    });

    const juntos = logged.join(' ');
    expect(juntos).toContain('erro não tratado');
    expect(juntos).toContain('promessa rejeitada sem tratamento');
    // A árvore continua montada: nenhum estado de erro foi criado.
    expect(boundary.state.error).toBeNull();
  });
});
