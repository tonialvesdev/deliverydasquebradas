import type { StorefrontOrder } from '../types';

/** Uma mensagem do chat do pedido (loja ↔ cliente). */
export interface MensagemChat {
  id: string;
  businessId: string;
  orderId: string;
  from: 'cliente' | 'loja';
  text: string;
  createdAt: string;
  /** Quando o outro lado viu. */
  readAt?: string;
}

/** Uma conversa na lista do painel. */
export interface ConversaChat {
  orderId: string;
  orderNumber: number;
  customerName: string;
  status: StorefrontOrder['status'];
  ultima?: { text: string; from: MensagemChat['from']; createdAt: string };
  naoLidas: number;
  /** Para ordenar: a última mensagem ou, sem mensagens, o pedido. */
  atividade: string;
}

const MAXIMO = 600;

/** Texto limpo da mensagem (sem espaços sobrando, até 600 caracteres), ou vazio. */
export function textoDaMensagem(valor: unknown) {
  if (typeof valor !== 'string') return '';
  return valor
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAXIMO);
}

/**
 * Conversas do painel: todo pedido com mensagem, mais os pedidos em andamento das últimas 12 horas (para a loja
 * puxar conversa). As com mensagem nova do cliente primeiro; depois, a atividade mais recente.
 */
export function resumoDasConversas(pedidos: StorefrontOrder[], mensagens: MensagemChat[], agora = Date.now()) {
  const porPedido = new Map<string, MensagemChat[]>();
  for (const mensagem of mensagens)
    porPedido.set(mensagem.orderId, [...(porPedido.get(mensagem.orderId) ?? []), mensagem]);
  const recente = (pedido: StorefrontOrder) =>
    !['finished', 'cancelled'].includes(pedido.status) && agora - Date.parse(pedido.createdAt) < 12 * 3_600_000;
  return pedidos
    .filter((pedido) => porPedido.has(pedido.id) || recente(pedido))
    .map((pedido): ConversaChat => {
      const lista = [...(porPedido.get(pedido.id) ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const ultima = lista.at(-1);
      return {
        orderId: pedido.id,
        orderNumber: pedido.orderNumber,
        customerName: pedido.customerName,
        status: pedido.status,
        ...(ultima ? { ultima: { text: ultima.text, from: ultima.from, createdAt: ultima.createdAt } } : {}),
        naoLidas: lista.filter((mensagem) => mensagem.from === 'cliente' && !mensagem.readAt).length,
        atividade: ultima?.createdAt ?? pedido.createdAt
      };
    })
    .sort((a, b) => Number(b.naoLidas > 0) - Number(a.naoLidas > 0) || b.atividade.localeCompare(a.atividade))
    .slice(0, 100);
}

/** Primeiro nome do cliente para as respostas prontas ("Cliente iFood" e vazios viram uma saudação neutra). */
const primeiroNome = (nome: string) => {
  const primeiro = nome.trim().split(/\s+/)[0] ?? '';
  return primeiro && !/^cliente$/i.test(primeiro) ? primeiro.slice(0, 30) : '';
};

/**
 * Respostas prontas do chat do pedido, conforme a etapa. Só preenchem a caixa de texto: a equipe confere e envia.
 */
export function respostasProntas(nomeCliente: string, status: StorefrontOrder['status']) {
  const nome = primeiroNome(nomeCliente);
  const ola = nome ? `Olá, ${nome}!` : 'Olá!';
  const porEtapa: Partial<Record<StorefrontOrder['status'], string>> = {
    waiting: `${ola} Recebemos o seu pedido e já vamos confirmar.`,
    preparing: `${ola} Seu pedido já está sendo preparado.`,
    delivery: `${ola} Seu pedido já saiu e está a caminho.`,
    finished: `Obrigado pela preferência${nome ? `, ${nome}` : ''}! Se puder, deixe sua avaliação: ela ajuda muito a loja.`
  };
  return [
    `${ola} Obrigado pelo contato, estou verificando e já te respondo.`,
    porEtapa[status],
    'Posso ajudar em mais alguma coisa?'
  ].filter((texto): texto is string => Boolean(texto));
}
