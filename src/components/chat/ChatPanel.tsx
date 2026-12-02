import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { ConversaChat } from '../../utils/chatPedido';
import { respostasProntas } from '../../utils/chatPedido';
import { ChatPedido } from './ChatPedido';
import './chat.css';

const STATUS: Record<ConversaChat['status'], string> = {
  waiting: 'Aguardando',
  preparing: 'Em preparo',
  ready: 'Pronto',
  delivery: 'Saiu para entrega',
  finished: 'Concluído',
  cancelled: 'Cancelado'
};
const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

/**
 * Módulo Chat do painel: as conversas com os clientes dos pedidos. Aparecem os pedidos com mensagem e os em
 * andamento (a loja pode puxar conversa). A lista se atualiza a cada 10 segundos.
 */
/** `backLabel`: texto do botão de cima (no gestor de pedidos o chat abre na lateral e o botão fecha). */
export function ChatPanel({ onBack, backLabel = '‹ Início' }: { onBack: () => void; backLabel?: string }) {
  const [conversas, setConversas] = useState<ConversaChat[] | null>(null);
  // Vindo do cartão do pedido no PDV (?pedido=<id>): a conversa já abre.
  const [aberta, setAberta] = useState<string | null>(() => new URLSearchParams(window.location.search).get('pedido'));
  const [erro, setErro] = useState('');

  const atualizar = useCallback(async () => {
    try {
      setConversas((await api.conversasDoChat()).conversas);
      setErro('');
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar as conversas.');
    }
  }, []);

  useEffect(() => {
    void atualizar();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void atualizar();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [atualizar]);

  const conversa = conversas?.find((item) => item.orderId === aberta);
  const carregar = useCallback(async () => {
    const resposta = await api.mensagensDoChat(aberta!);
    return resposta.mensagens;
  }, [aberta]);
  const enviar = useCallback((texto: string) => api.responderChat(aberta!, texto), [aberta]);

  return (
    <section className="operations-module store-tool chat-painel">
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          {backLabel}
        </button>
        <p>Operação</p>
        <h1>Chat</h1>
        <span>
          Converse com quem está fazendo pedido. O cliente escreve pela tela de acompanhamento do pedido e vê a sua
          resposta na hora.
        </span>
      </header>
      {erro && (
        <p className="store-tool-error" role="alert">
          {erro}
        </p>
      )}
      <div className="chat-painel-grade">
        <ul className="chat-conversas" aria-label="Conversas">
          {conversas === null ? (
            <li className="chat-aviso">Carregando…</li>
          ) : conversas.length === 0 ? (
            <li className="chat-aviso">Nenhuma conversa ainda. Os pedidos em andamento aparecem aqui.</li>
          ) : (
            conversas.map((item) => (
              <li key={item.orderId}>
                <button
                  type="button"
                  className={item.orderId === aberta ? 'is-aberta' : undefined}
                  onClick={() => {
                    setAberta(item.orderId);
                    // Ao abrir, as mensagens viram lidas: a lista atualiza logo depois.
                    window.setTimeout(() => void atualizar(), 800);
                  }}
                >
                  <span className="chat-conversa-topo">
                    <strong>
                      #{item.orderNumber} · {item.customerName}
                    </strong>
                    {item.naoLidas > 0 && <em aria-label={`${item.naoLidas} não lida(s)`}>{item.naoLidas}</em>}
                  </span>
                  <small>
                    {STATUS[item.status]} · {quando(item.atividade)}
                  </small>
                  {item.ultima && (
                    <span className="chat-conversa-ultima">
                      {item.ultima.from === 'loja' ? 'Você: ' : ''}
                      {item.ultima.text}
                    </span>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
        <div className="chat-painel-conversa">
          {conversa ? (
            <ChatPedido
              key={conversa.orderId}
              lado="loja"
              titulo={`Pedido #${conversa.orderNumber} · ${conversa.customerName}`}
              vazio="Nenhuma mensagem ainda. Escreva para o cliente: ele vê na tela do pedido."
              fechado={conversa.status === 'cancelled'}
              respostas={respostasProntas(conversa.customerName, conversa.status)}
              carregar={carregar}
              enviar={enviar}
            />
          ) : (
            <p className="chat-aviso">Escolha uma conversa à esquerda.</p>
          )}
        </div>
      </div>
    </section>
  );
}
