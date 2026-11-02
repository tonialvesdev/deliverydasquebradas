import { expect, test as base } from '@playwright/test';

/**
 * `test` do Playwright com uma regra a mais: qualquer erro de JavaScript na página (exceção não tratada)
 * ou `console.error` faz o teste falhar no fim. Um teste que espera erro de rede (modo offline) chama
 * `errosDoNavegador.ignorar(/padrão/)`.
 */
export type ErrosDoNavegador = {
  /** Erros que o teste espera (ex.: requisições abortadas de propósito). */
  ignorar: (padrao: RegExp) => void;
  /** Tudo o que a página registrou como erro até agora. */
  lista: () => string[];
};

export const test = base.extend<{ errosDoNavegador: ErrosDoNavegador }>({
  errosDoNavegador: [
    async ({ page }, use) => {
      const registrados: string[] = [];
      const ignorados: RegExp[] = [];
      page.on('pageerror', (erro) => registrados.push(`exceção: ${erro.message}`));
      page.on('console', (mensagem) => {
        if (mensagem.type() === 'error') registrados.push(`console.error: ${mensagem.text()}`);
      });
      await use({
        ignorar: (padrao) => {
          ignorados.push(padrao);
        },
        lista: () => registrados.filter((erro) => !ignorados.some((padrao) => padrao.test(erro)))
      });
      expect(
        registrados.filter((erro) => !ignorados.some((padrao) => padrao.test(erro))),
        'erros de JavaScript/console na página'
      ).toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };
