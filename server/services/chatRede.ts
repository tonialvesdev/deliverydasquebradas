import { randomUUID } from 'node:crypto';
import { findOne, mutateCollection, readCollection } from '../database/repository';
import { chamadaDoPedido, type Chamada } from './despachoRede';

/**
 * Conversas de cada entrega da rede. Quatro canais por pedido:
 * - cliente: entregador ↔ cliente (pelo acompanhamento do pedido);
 * - loja: entregador ↔ loja (pelo gestor de pedidos);
 * - suporte: entregador ↔ atendente da Central;
 * - contestacao: cliente ↔ atendente (cliente ausente que quer contestar).
 * Cliente e loja fecham 1 hora depois da entrega; suporte e contestação ficam abertos até o atendente resolver.
 */

export type Canal = 'cliente' | 'loja' | 'suporte' | 'contestacao';
export type Papel = 'entregador' | 'cliente' | 'loja' | 'suporte';
export const CANAIS: Canal[] = ['cliente', 'loja', 'suporte', 'contestacao'];
const COLECAO_MENSAGENS = 'rede-mensagens';
const COLECAO_CONVERSAS = 'rede-conversas';
const FECHA_DEPOIS_MS = 60 * 60_000;
export const TAMANHO_MAXIMO = 1000;

/** Quem participa de cada canal. */
export const PARTICIPANTES: Record<Canal, [Papel, Papel]> = {
  cliente: ['entregador', 'cliente'],
  loja: ['entregador', 'loja'],
  suporte: ['entregador', 'suporte'],
  contestacao: ['cliente', 'suporte']
};

export type Mensagem = {
  id: string;
  conversa: string;
  autor: Papel;
  autorNome: string;
  texto: string;
  em: string;
};
export type Conversa = {
  /** pedido:canal */
  id: string;
  pedido: string;
  canal: Canal;
  businessId: string;
  entregadorId?: string;
  criadaEm: string;
  ultimaEm: string;
  ultimaMensagem: string;
  ultimoAutor: Papel;
  /** Até quando cada participante já leu. */
  lidas: Partial<Record<Papel, string>>;
  resolvidaEm?: string;
};

export const idDaConversa = (pedido: string, canal: Canal) => `${pedido}:${canal}`;

/** Canal aberto para escrever agora? */
export function canalAberto(
  canal: Canal,
  chamada: Chamada | undefined,
  conversa: Conversa | undefined,
  agora = Date.now()
) {
  if (canal === 'suporte' || canal === 'contestacao') return !conversa?.resolvidaEm;
  if (!chamada?.entregadorId) return false;
  if (chamada.situacao === 'aceita') return true;
  const fim = chamada.entregueEm ?? chamada.atualizadaEm;
  return (
    (chamada.situacao === 'entregue' || chamada.situacao === 'cancelada') && agora - Date.parse(fim) < FECHA_DEPOIS_MS
  );
}

export async function mensagensDa(conversa: string) {
  return (await readCollection<Mensagem>(COLECAO_MENSAGENS))
    .filter((item) => item.conversa === conversa)
    .sort((a, b) => a.em.localeCompare(b.em));
}

export const conversaPorId = (id: string) => findOne<Conversa>(COLECAO_CONVERSAS, id);

/** Mensagens que este participante ainda não viu (escritas pelo outro lado). */
export function naoLidas(conversa: Conversa | undefined, mensagens: Mensagem[], papel: Papel) {
  const lida = conversa?.lidas[papel] ?? '';
  return mensagens.filter((item) => item.autor !== papel && item.em > lida).length;
}

/** O que cada tela precisa de uma conversa: mensagens, se está aberta e quantas o papel não leu. */
export async function verConversa(pedido: string, canal: Canal, papel: Papel, marcarLida = true) {
  const id = idDaConversa(pedido, canal);
  const [conversa, mensagens, chamada] = await Promise.all([
    conversaPorId(id),
    mensagensDa(id),
    chamadaDoPedido(pedido)
  ]);
  const pendentes = naoLidas(conversa, mensagens, papel);
  if (marcarLida && conversa && pendentes) await marcarComoLida(id, papel);
  return {
    canal,
    aberta: canalAberto(canal, chamada, conversa),
    naoLidas: marcarLida ? 0 : pendentes,
    resolvida: Boolean(conversa?.resolvidaEm),
    mensagens: mensagens.map(({ autor, autorNome, texto, em, id: mensagemId }) => ({
      id: mensagemId,
      autor,
      autorNome,
      texto,
      em
    }))
  };
}

export async function marcarComoLida(id: string, papel: Papel, agora = new Date().toISOString()) {
  await mutateCollection<Conversa, true>(COLECAO_CONVERSAS, (itens) => ({
    items: itens.map((item) => (item.id === id ? { ...item, lidas: { ...item.lidas, [papel]: agora } } : item)),
    result: true
  }));
}

/** Envia uma mensagem (cria a conversa na primeira). */
export async function enviarMensagem(
  pedido: string,
  canal: Canal,
  autor: Papel,
  autorNome: string,
  texto: string,
  agora = new Date()
): Promise<{ ok: true } | { erro: string; status: number }> {
  const limpo = texto.replace(/\s+/g, ' ').trim().slice(0, TAMANHO_MAXIMO);
  if (!limpo) return { erro: 'Escreva a mensagem.', status: 400 };
  if (!PARTICIPANTES[canal].includes(autor)) return { erro: 'Você não participa desta conversa.', status: 403 };
  const chamada = await chamadaDoPedido(pedido);
  if (!chamada) return { erro: 'Entrega não encontrada.', status: 404 };
  const id = idDaConversa(pedido, canal);
  const conversa = await conversaPorId(id);
  if (!canalAberto(canal, chamada, conversa, agora.getTime()))
    return { erro: 'Esta conversa já foi encerrada.', status: 409 };
  const em = agora.toISOString();
  await mutateCollection<Mensagem, true>(COLECAO_MENSAGENS, (itens) => ({
    items: [...itens, { id: randomUUID(), conversa: id, autor, autorNome, texto: limpo, em }],
    result: true
  }));
  await mutateCollection<Conversa, true>(COLECAO_CONVERSAS, (itens) => {
    const atual = itens.find((item) => item.id === id);
    const nova: Conversa = {
      id,
      pedido,
      canal,
      businessId: chamada.businessId,
      entregadorId: chamada.entregadorId,
      criadaEm: atual?.criadaEm ?? em,
      ultimaEm: em,
      ultimaMensagem: limpo.slice(0, 140),
      ultimoAutor: autor,
      lidas: { ...atual?.lidas, [autor]: em },
      // Mensagem nova reabre o caso no suporte.
      resolvidaEm: autor === 'suporte' ? atual?.resolvidaEm : undefined
    };
    return { items: [...itens.filter((item) => item.id !== id), nova], result: true };
  });
  return { ok: true };
}

/** Central: conversas de suporte e contestação, as não resolvidas primeiro. */
export async function conversasDoSuporte() {
  const conversas = (await readCollection<Conversa>(COLECAO_CONVERSAS)).filter(
    (item) => item.canal === 'suporte' || item.canal === 'contestacao'
  );
  return conversas.sort(
    (a, b) => Number(Boolean(a.resolvidaEm)) - Number(Boolean(b.resolvidaEm)) || b.ultimaEm.localeCompare(a.ultimaEm)
  );
}

export async function resolverConversa(id: string, agora = new Date().toISOString()) {
  return mutateCollection<Conversa, Conversa>(COLECAO_CONVERSAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === id);
    if (indice < 0) return null;
    const copia = [...itens];
    copia[indice] = { ...itens[indice], resolvidaEm: agora, lidas: { ...itens[indice].lidas, suporte: agora } };
    return { items: copia, result: copia[indice] };
  });
}

/** Total não lido de um papel nos canais de um pedido (badge do app). */
export async function naoLidasDoPedido(pedido: string, papel: Papel) {
  let total = 0;
  for (const canal of CANAIS.filter((item) => PARTICIPANTES[item].includes(papel))) {
    const id = idDaConversa(pedido, canal);
    const conversa = await conversaPorId(id);
    if (!conversa || conversa.ultimoAutor === papel) continue;
    total += naoLidas(conversa, await mensagensDa(id), papel);
  }
  return total;
}
