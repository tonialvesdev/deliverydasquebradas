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

/** Conta de cliente do app criada uma vez por processo: para pedir pelo app é preciso estar logado. */
let sessaoDoCliente: Promise<unknown> | undefined;

export const test = base.extend<{ errosDoNavegador: ErrosDoNavegador; clienteLogado: void }>({
  clienteLogado: [
    async ({ page, request }, use) => {
      sessaoDoCliente ??= (async () => {
        const resposta = await request.post('/api/cliente/cadastro', {
          data: {
            nome: 'Cliente dos Testes',
            email: `cliente-e2e-${process.pid}-${Date.now()}@teste.test`,
            celular: `119${String(Date.now()).slice(-8)}`,
            senha: 'senha-dos-testes-123'
          }
        });
        if (!resposta.ok()) throw new Error(`conta de cliente do teste: ${resposta.status()}`);
        return resposta.json();
      })();
      const sessao = await sessaoDoCliente;
      await page.addInitScript((valor) => {
        try {
          window.localStorage.setItem('ddq-cliente-sessao', valor);
        } catch {
          /* página sem armazenamento */
        }
      }, JSON.stringify(sessao));
      await use();
    },
    { auto: true }
  ],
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
