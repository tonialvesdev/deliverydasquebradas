import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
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

/* ---------- esqueci a senha: link de uso único por e-mail (só o hash do código fica guardado) ---------- */

const COLECAO_SENHA = 'clientes-app-senha';
const VALIDADE_DO_LINK_MS = 60 * 60 * 1000;
const hashDoCodigo = (codigo: string) => createHash('sha256').update(codigo).digest('hex');
type PedidoDeSenha = { id: string; clienteId: string; hash: string; venceEm: string };

/** Cria o código do link (vale 1 hora; um novo anula os anteriores do mesmo cliente). */
export async function criarCodigoDeSenha(clienteId: string, agora = new Date()) {
  const codigo = randomBytes(32).toString('base64url');
  const pedido: PedidoDeSenha = {
    id: randomUUID(),
    clienteId,
    hash: hashDoCodigo(codigo),
    venceEm: new Date(agora.getTime() + VALIDADE_DO_LINK_MS).toISOString()
  };
  await mutateCollection<PedidoDeSenha, undefined>(COLECAO_SENHA, (itens) => ({
    items: [...itens.filter((item) => item.clienteId !== clienteId && new Date(item.venceEm) > agora), pedido],
    result: undefined
  }));
  return codigo;
}

/** Usa o código (uma vez só) e devolve o id do cliente, ou null se for inválido ou vencido. */
export async function usarCodigoDeSenha(codigo: string, agora = new Date()) {
  const hash = hashDoCodigo(codigo);
  const achado = await mutateCollection<PedidoDeSenha, string | null>(COLECAO_SENHA, (itens) => {
    const pedido = itens.find((item) => item.hash === hash && new Date(item.venceEm) > agora);
    return {
      items: itens.filter((item) => new Date(item.venceEm) > agora && (!pedido || item.clienteId !== pedido.clienteId)),
      result: pedido?.clienteId ?? null
    };
  });
  return achado ?? null;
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
