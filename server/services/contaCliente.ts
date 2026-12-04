import { createHmac, timingSafeEqual } from 'node:crypto';
import { deriveSecretKey } from '../auth/session';
import { mutateCollection, readCollection } from '../database/repository';

/**
 * Contas dos clientes do app Delivery das Quebradas (quem pede). Separadas das contas das lojas (`users`) e dos
 * entregadores da rede: e-mail, nome e celular (obrigatório), com senha ou pelo Google.
 */

export const COLECAO_CLIENTES = 'clientes-app';

export interface ClienteApp {
  id: string;
  nome: string;
  email: string;
  /** Só dígitos, com DDD (11 dígitos). */
  celular: string;
  /** Ausente em quem entrou só pelo Google. */
  senha?: string;
  google?: boolean;
  criadoEm: string;
  atualizadoEm: string;
}

export type ClientePublico = Pick<ClienteApp, 'id' | 'nome' | 'email' | 'celular' | 'criadoEm'> & {
  temSenha: boolean;
  google: boolean;
};

export const clientePublico = (cliente: ClienteApp): ClientePublico => ({
  id: cliente.id,
  nome: cliente.nome,
  email: cliente.email,
  celular: cliente.celular,
  criadoEm: cliente.criadoEm,
  temSenha: Boolean(cliente.senha),
  google: Boolean(cliente.google)
});

export const todosClientes = () => readCollection<ClienteApp>(COLECAO_CLIENTES);

export async function clientePorId(id: string) {
  return (await todosClientes()).find((item) => item.id === id);
}

export async function clientePorEmail(email: string) {
  return (await todosClientes()).find((item) => item.email === email);
}

/** Grava um cliente novo; recusa e-mail ou celular já usados. */
export async function criarCliente(novo: ClienteApp): Promise<ClienteApp | { erro: string }> {
  const resultado = await mutateCollection<ClienteApp, ClienteApp | { erro: string }>(COLECAO_CLIENTES, (itens) => {
    if (itens.some((item) => item.email === novo.email))
      return { items: itens, result: { erro: 'Já existe uma conta com este e-mail. Entre com ela.' } };
    if (itens.some((item) => item.celular === novo.celular))
      return { items: itens, result: { erro: 'Já existe uma conta com este celular. Entre com ela.' } };
    return { items: [...itens, novo], result: novo };
  });
  return resultado ?? { erro: 'Não foi possível criar a conta.' };
}

/** Muda um cliente dentro de uma transação. `mudar` devolve o novo cadastro ou uma mensagem de erro. */
export async function mudarCliente(
  id: string,
  mudar: (atual: ClienteApp, todos: ClienteApp[]) => ClienteApp | { erro: string }
): Promise<ClienteApp | { erro: string } | null> {
  return mutateCollection<ClienteApp, ClienteApp | { erro: string }>(COLECAO_CLIENTES, (itens) => {
    const indice = itens.findIndex((item) => item.id === id);
    if (indice < 0) return null;
    const resultado = mudar(itens[indice], itens);
    if ('erro' in resultado) return { items: itens, result: resultado };
    const proximo = [...itens];
    proximo[indice] = { ...resultado, atualizadoEm: new Date().toISOString() };
    return { items: proximo, result: proximo[indice] };
  });
}

export async function excluirCliente(id: string) {
  return mutateCollection<ClienteApp, boolean>(COLECAO_CLIENTES, (itens) =>
    itens.some((item) => item.id === id) ? { items: itens.filter((item) => item.id !== id), result: true } : null
  );
}

/* ---------- sessão do cliente (token assinado, diferente do token das lojas e dos entregadores) ---------- */

const DIAS_DA_SESSAO = 90;
const chaveSessao = () => deriveSecretKey('cliente-app-sessao');
const assinar = (texto: string) => createHmac('sha256', chaveSessao()).update(texto).digest('base64url');

export function criarSessaoCliente(clienteId: string) {
  const carga = Buffer.from(
    JSON.stringify({ sub: clienteId, exp: Math.floor(Date.now() / 1000) + DIAS_DA_SESSAO * 86_400 })
  ).toString('base64url');
  return `cli1.${carga}.${assinar(carga)}`;
}

/** Id do cliente do token, ou null se o token for inválido, adulterado ou vencido. */
export function clienteDaSessao(token: string | undefined): string | null {
  const partes = (token ?? '').split('.');
  if (partes.length !== 3 || partes[0] !== 'cli1') return null;
  const esperado = Buffer.from(assinar(partes[1]));
  const recebido = Buffer.from(partes[2]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  try {
    const dados = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8')) as { sub?: unknown; exp?: unknown };
    if (typeof dados.sub !== 'string' || typeof dados.exp !== 'number' || dados.exp * 1000 < Date.now()) return null;
    return dados.sub;
  } catch {
    return null;
  }
}
