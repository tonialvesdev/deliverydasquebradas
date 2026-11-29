import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './client';

/** 502/503/504 podem vir do proxy (servidor fora do ar) ou do servidor (serviço externo falhou): a tela diferencia. */
const SEM_CONEXAO = 'Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.';

const responder = (status: number, corpo: string, tipo = 'application/json') =>
  vi.stubGlobal('fetch', async () => new Response(corpo, { status, headers: { 'Content-Type': tipo } }));

const falhaDe = async () => {
  const erro = await api.resendEmailConfirmation().catch((reason: unknown) => reason);
  expect(erro).toBeInstanceOf(ApiError);
  return erro as ApiError;
};

afterEach(() => vi.unstubAllGlobals());

describe('erros 502, 503 e 504', () => {
  it.each([502, 503, 504])('%i com mensagem do servidor mostra o motivo real', async (status) => {
    responder(status, JSON.stringify({ message: 'O Mercado Pago recusou a chave.' }));
    const erro = await falhaDe();
    expect(erro.message).toBe('O Mercado Pago recusou a chave.');
    expect(erro.status).toBe(status);
  });

  it.each([502, 503, 504])('%i com a página de erro do proxy continua sendo falta de conexão', async (status) => {
    responder(status, '<html><body>Bad Gateway</body></html>', 'text/html');
    const erro = await falhaDe();
    expect(erro.message).toBe(SEM_CONEXAO);
    expect(erro.status).toBe(0);
  });

  it('JSON sem mensagem também é tratado como falta de conexão', async () => {
    responder(502, JSON.stringify({ error: 'bad gateway' }));
    expect((await falhaDe()).status).toBe(0);
  });
});

describe('outras respostas', () => {
  it('sem resposta nenhuma é falta de conexão', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    const erro = await falhaDe();
    expect(erro.message).toBe(SEM_CONEXAO);
    expect(erro.status).toBe(0);
  });

  it('recusa comum continua com a mensagem do servidor', async () => {
    responder(409, JSON.stringify({ message: 'E-mail já confirmado.' }));
    const erro = await falhaDe();
    expect(erro.message).toBe('E-mail já confirmado.');
    expect(erro.status).toBe(409);
  });
});
