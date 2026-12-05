import { useCallback, useEffect, useState } from 'react';

/**
 * Conta do cliente do app (quem pede): sessão guardada no aparelho e as chamadas a /api/cliente. Separada da
 * sessão das lojas (painel) e da dos entregadores.
 */

export interface ClienteConta {
  id: string;
  nome: string;
  email: string;
  celular: string;
  criadoEm: string;
  temSenha: boolean;
  google: boolean;
}

type Entrada = { token: string; cliente: ClienteConta };
export type RespostaGoogle = Entrada | { precisaCelular: true; nome: string; email: string };

const CHAVE = 'ddq-cliente-sessao';
const EVENTO = 'ddq-cliente-mudou';

function lerSessao(): Entrada | null {
  try {
    const salvo = JSON.parse(window.localStorage.getItem(CHAVE) || 'null') as Entrada | null;
    return salvo?.token && salvo.cliente ? salvo : null;
  } catch {
    return null;
  }
}

function gravarSessao(sessao: Entrada | null) {
  try {
    if (sessao) window.localStorage.setItem(CHAVE, JSON.stringify(sessao));
    else window.localStorage.removeItem(CHAVE);
  } catch {
    /* aparelho sem armazenamento: a sessão vale só nesta página */
  }
  memoria = sessao;
  window.dispatchEvent(new Event(EVENTO));
}

let memoria: Entrada | null = typeof window === 'undefined' ? null : lerSessao();

async function chamar<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(`/api/cliente${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        ...(memoria?.token ? { 'x-cliente-token': memoria.token } : {})
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.');
  }
  const dados = (await resposta.json().catch(() => null)) as (T & { message?: string }) | null;
  if (resposta.status === 401 && caminho === '/eu') gravarSessao(null);
  if (!resposta.ok) throw new Error(dados?.message || 'Não foi possível concluir. Tente de novo.');
  return dados as T;
}

export const contaCliente = {
  opcoes: () => chamar<{ googleClientId: string | null }>('GET', '/opcoes'),
  cadastrar: async (dados: { nome: string; email: string; celular: string; senha: string }) =>
    gravarSessao(await chamar<Entrada>('POST', '/cadastro', dados)),
  entrar: async (email: string, senha: string) =>
    gravarSessao(await chamar<Entrada>('POST', '/entrar', { email, senha })),
  /** Sem conta ainda, devolve o pedido do celular; com conta (ou já com o celular), entra. */
  google: async (credential: string, extra?: { celular: string; nome?: string }) => {
    const resposta = await chamar<RespostaGoogle>('POST', '/google', { credential, ...extra });
    if ('token' in resposta) gravarSessao(resposta);
    return resposta;
  },
  /** Pede o link para criar uma senha nova (vai por e-mail); devolve a mensagem para mostrar. */
  esqueciSenha: async (email: string) =>
    (await chamar<{ message: string }>('POST', '/senha/esqueci', { email })).message,
  /** Senha nova com o código do link do e-mail: troca e já entra. */
  novaSenha: async (codigo: string, senha: string) =>
    gravarSessao(await chamar<Entrada>('POST', '/senha/nova', { codigo, senha })),
  atualizar: async (dados: { nome: string; celular: string }) => {
    const { cliente } = await chamar<{ cliente: ClienteConta }>('PUT', '/eu', dados);
    if (memoria) gravarSessao({ ...memoria, cliente });
  },
  /** Confere a sessão guardada (conta excluída ou sessão vencida saem). */
  conferir: async () => {
    if (!memoria) return;
    const { cliente } = await chamar<{ cliente: ClienteConta }>('GET', '/eu');
    if (memoria) gravarSessao({ ...memoria, cliente });
  },
  sair: () => gravarSessao(null),
  excluir: async () => {
    await chamar('DELETE', '/eu');
    gravarSessao(null);
  }
};

/** Cliente da sessão (ou null), atualizado quando entra, sai ou muda os dados em qualquer tela. */
export function useClienteConta() {
  const [cliente, setCliente] = useState<ClienteConta | null>(() => memoria?.cliente ?? null);
  const atualizar = useCallback(() => setCliente(memoria?.cliente ?? null), []);
  useEffect(() => {
    window.addEventListener(EVENTO, atualizar);
    // Outra aba entrou ou saiu.
    const outraAba = (event: StorageEvent) => {
      if (event.key !== CHAVE) return;
      memoria = lerSessao();
      atualizar();
    };
    window.addEventListener('storage', outraAba);
    contaCliente.conferir().catch(() => undefined);
    return () => {
      window.removeEventListener(EVENTO, atualizar);
      window.removeEventListener('storage', outraAba);
    };
  }, [atualizar]);
  return cliente;
}

/** "(11) 91234-5678" enquanto digita. */
export function mascaraCelular(valor: string) {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export const celularValido = (valor: string) => /^[1-9]{2}9\d{8}$/.test(valor.replace(/\D/g, ''));
